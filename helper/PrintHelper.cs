// PrintLayoutHelper — print engine nativo para PrintLayout.
//
// Existencia: webContents.print() de Electron no permite pasar un DEVMODE
// custom; cualquier configuracion que el usuario toque en el dialogo nativo
// que abre Chromium queda como default del sistema. Esto rompia el resto de
// las apps en las PCs del local. Adobe Reader / Word / Notepad usan la API
// DocumentProperties de Win32 sobre un DEVMODE en memoria: las preferencias
// elegidas SOLO viven en ese DEVMODE — el sistema queda intacto. Eso es lo
// que hace este helper.
//
// Modos (MODE=...):
//   print     (default) — imprime las hojas. Acepta DEVMODE_FILE para usar
//                         preferencias guardadas por la app.
//   configure          — abre DocumentProperties sobre una copia en memoria
//                         del DEVMODE del driver, devuelve el DEVMODE
//                         resultante en stdout (DEVMODE_OUT=<base64>).
//                         NO escribe nada al DEVMODE del sistema.
//   pageinfo           — devuelve tamano fisico de hoja + area imprimible +
//                         margenes + orientacion + duplex (en mm) + tipo de
//                         papel, calidad y gestion de color, del DEVMODE_FILE
//                         o del default del driver. No imprime.
//   setdefault         — escribe el DEVMODE_FILE como PREDETERMINADO de Windows
//                         para esa impresora (SetPrinter nivel 9 = per-user, sin
//                         admin; si falla, intenta el nivel 8 = global, que si
//                         lo pide). Asi lo que se configura desde PrintLayout
//                         vale tambien para Corel y el resto de los programas.
//
// Protocolo: lee key=value de stdin (1 por linea), termina con END=1.
//   MODE=<print|configure|pageinfo|setdefault>  default print
//   DEVICE=<name>           obligatorio en configure/pageinfo/setdefault; opcional en print
//   COPIES=<n>              opcional (print)
//   SHOW_DIALOG=<0|1>       default 1 (print) — si 0, silent
//   WIDTH_MM=<float>        ancho hoja en mm (print) — default de PAGE_MM
//   HEIGHT_MM=<float>       alto hoja en mm (print) — default de PAGE_MM
//   PAPER_MM=<w>,<h>        opcional (print) — hoja REAL en mm, SIN el ajuste de
//                           tamano (%). Sin preferencias guardadas se pide al
//                           driver el papel de su lista que calce a +-0,5 mm
//                           (apaisado si va cruzado); si ninguno, a medida. El
//                           dibujo sigue yendo a WIDTH_MM/HEIGHT_MM/PAGE_MM.
//                           Con preferencias guardadas no se usa (manda el DEVMODE).
//   PAGE_MM=<w>,<h>         opcional — tamano de dibujo de la SIGUIENTE hoja en
//                           mm (PDF de tamanos mixtos). Va antes de su PAGE=.
//   PAGE_ROT=<0|90|180|270> opcional — rota la SIGUIENTE hoja (orientacion auto).
//   PAGE=<path>             una linea por hoja PNG (print)
//   DEVMODE_FILE=<path>     opcional — bin con DEVMODE guardado.
//                           En print: se aplica al PrinterSettings.
//                           En configure: precarga al abrir DocumentProperties.
//                           En pageinfo: se lee para orientacion/duplex + CreateDC.
//   END=1                   fin de input
//
// Output a stdout, una key=value por linea:
//   OK=1                          ok
//   OK=0 + CANCELED=1             usuario cancelo
//   OK=0 + ERROR=<msg>            error
//   DEVMODE_OUT=<base64>          (configure ok) bytes del DEVMODE resultante
//   PAPER_W_MM / PAPER_H_MM       (pageinfo) tamano fisico de la hoja
//   PRINT_W_MM / PRINT_H_MM       (pageinfo) area imprimible
//   MARGIN_L_MM / MARGIN_T_MM     (pageinfo) margen no imprimible sup-izq
//   ORIENTATION=<portrait|landscape>  (pageinfo)
//   DUPLEX=<0|1>                  (pageinfo) doble faz si/no
//   PAPER_NAME=<texto>            (pageinfo) nombre del tamano de hoja
//   MEDIA_NAME=<texto>            (pageinfo) tipo de papel del driver ("" = no lo dice)
//   QUALITY_NAME=<texto>          (pageinfo) calidad ("" = no lo dice)
//   ICM_NAME=<texto>              (pageinfo) gestion de color del driver
//   ICM_ON=<0|1|?>                (pageinfo) 1 = el driver gestiona el color
//   LEVEL=<8|9>                   (setdefault) nivel con el que se pudo escribir
//
// Exit codes: 0 ok, 1 error, 2 canceled.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace PrintLayoutHelper {
    static class Program {
        static readonly List<string> PagePaths = new List<string>();
        // Tamano (mm) y rotacion (grados) por hoja. Paralelos a PagePaths.
        // Se pueblan con las lineas PAGE_MM=<w>,<h> y PAGE_ROT=<0|90|180|270>
        // que preceden a cada PAGE=. 0 en PageW/PageH => usar _widthMm/_heightMm.
        // Sirve para PDF de paginas de tamanos MIXTOS y orientacion automatica.
        static readonly List<float> PageW = new List<float>();
        static readonly List<float> PageH = new List<float>();
        static readonly List<int> PageRot = new List<int>();
        static int _pageIdx = 0;
        static float _widthMm = 0;
        static float _heightMm = 0;
        // Cuando se aplica un DEVMODE guardado por la app (preferencias propias
        // del usuario para esa impresora), respetamos su PaperSize/Margins/
        // Orientation en vez de forzar nuestro MakePaperSize sintetico. Esto
        // es lo que el usuario espera: si configuro un papel especifico en
        // Preferencias, ese papel se usa al imprimir.
        static bool _useDevModePaper = false;
        // Hoja REAL en mm (PAPER_MM=), sin el "Ajuste de tamano de impresion (%)".
        // Sin preferencias guardadas se busca en la lista de papeles del driver
        // uno que calce (A4, A3, SRA3...); recien si ninguno calza se pide papel
        // a medida. 0 = no vino (llamador viejo): se usa WIDTH_MM/HEIGHT_MM o el
        // PAGE_MM de cada hoja, como antes.
        static float _paperWmm = 0;
        static float _paperHmm = 0;
        // Ya se llamo a StartDoc en el camino con preferencias guardadas: a partir
        // de ahi una falla NO se reintenta por el otro camino (podria salir dos veces).
        internal static bool _createDcStarted = false;

        [STAThread]
        static int Main(string[] args) {
            try {
                // UTF-8 en stdin/stdout: Node escribe UTF-8. En winexe sin
                // consola adjunta, set de Encoding puede tirar "Invalid handle"
                // — lo abrazamos por las dudas. Si falla queda en default
                // (que en Windows AR suele ser CP1252, OK para ASCII puro).
                try {
                    Console.InputEncoding = new UTF8Encoding(false);
                    Console.OutputEncoding = new UTF8Encoding(false);
                } catch {
                    // ignore
                }

                Log("starting");

                string mode = "print";
                string device = null;
                int copies = 1;
                bool showDialog = true;
                string devmodeFile = null;
                string docName = "PrintLayout";

                // Tamano/rotacion pendientes para la PROXIMA linea PAGE=.
                float pendW = 0, pendH = 0;
                int pendRot = 0;

                string line;
                while ((line = Console.In.ReadLine()) != null) {
                    int eq = line.IndexOf('=');
                    if (eq <= 0) continue;
                    string k = line.Substring(0, eq);
                    string v = line.Substring(eq + 1);
                    if (k == "END") break;
                    else if (k == "MODE") mode = v;
                    else if (k == "DEVICE") device = v;
                    else if (k == "COPIES") int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out copies);
                    else if (k == "SHOW_DIALOG") showDialog = v == "1";
                    else if (k == "WIDTH_MM") float.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out _widthMm);
                    else if (k == "HEIGHT_MM") float.TryParse(v, NumberStyles.Float, CultureInfo.InvariantCulture, out _heightMm);
                    else if (k == "DEVMODE_FILE") devmodeFile = v;
                    else if (k == "DOC_NAME") { if (!string.IsNullOrEmpty(v)) docName = v; }
                    else if (k == "PAGE_MM") {
                        // "w,h" en mm — tamano de dibujo de la SIGUIENTE hoja.
                        pendW = 0; pendH = 0;
                        int comma = v.IndexOf(',');
                        if (comma > 0) {
                            float.TryParse(v.Substring(0, comma), NumberStyles.Float, CultureInfo.InvariantCulture, out pendW);
                            float.TryParse(v.Substring(comma + 1), NumberStyles.Float, CultureInfo.InvariantCulture, out pendH);
                        }
                    }
                    else if (k == "PAPER_MM") {
                        // "w,h" en mm — la hoja REAL (sin el ajuste de tamano %).
                        int comma = v.IndexOf(',');
                        if (comma > 0) {
                            float.TryParse(v.Substring(0, comma), NumberStyles.Float, CultureInfo.InvariantCulture, out _paperWmm);
                            float.TryParse(v.Substring(comma + 1), NumberStyles.Float, CultureInfo.InvariantCulture, out _paperHmm);
                        }
                    }
                    else if (k == "PAGE_ROT") { int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out pendRot); }
                    else if (k == "PAGE") {
                        PagePaths.Add(v);
                        PageW.Add(pendW); PageH.Add(pendH); PageRot.Add(pendRot);
                        pendW = 0; pendH = 0; pendRot = 0;
                    }
                }
                Log("read input: mode=" + mode + " pages=" + PagePaths.Count + " device=" + device + " copies=" + copies + " showDialog=" + showDialog + " devmodeFile=" + devmodeFile);

                if (mode == "configure") {
                    return RunConfigure(device, devmodeFile);
                }
                if (mode == "pageinfo") {
                    return RunPageInfo(device, devmodeFile);
                }
                if (mode == "setdefault") {
                    return RunSetDefault(device, devmodeFile);
                }

                if (PagePaths.Count == 0) {
                    WriteResult(false, "Sin hojas para imprimir.");
                    return 1;
                }
                if (_widthMm <= 0 || _heightMm <= 0) {
                    WriteResult(false, "Tamano de hoja invalido.");
                    return 1;
                }

                // Si tenemos un DEVMODE guardado para esta impresora, usamos el
                // path CreateDC (raw GDI) que respeta el DEVMODE 100% — paper,
                // calidad, color, bandeja, duplex, todo. PrinterSettings.
                // SetHdevmode de .NET tiene comportamiento erratico segun driver
                // (a veces ignora paper size); este path lo evita.
                if (!string.IsNullOrEmpty(devmodeFile) && File.Exists(devmodeFile) && !string.IsNullOrEmpty(device)) {
                    int? r = RunSavedDevModePath(() => {
                        byte[] dm = File.ReadAllBytes(devmodeFile);
                        return PrintViaCreateDC(device, dm, copies, docName);
                    });
                    if (r.HasValue) return r.Value;
                }

                var doc = new PrintDocument();
                doc.DocumentName = docName;
                doc.OriginAtMargins = false;
                doc.PrintPage += OnPrintPage;
                doc.QueryPageSettings += OnQueryPageSettings;

                if (!string.IsNullOrEmpty(device)) {
                    doc.PrinterSettings.PrinterName = device;
                }
                if (copies > 0) doc.PrinterSettings.Copies = (short)copies;

                // Aplicar DEVMODE guardado si existe — esto setea paper/calidad/
                // color/duplex/etc. del job sin tocar el DEVMODE del sistema.
                // PrinterSettings.SetHdevmode pisa Copies y PrinterName
                // internamente — los re-aplicamos despues.
                bool devModeApplied = false;
                if (!string.IsNullOrEmpty(devmodeFile) && File.Exists(devmodeFile)) {
                    try {
                        byte[] dm = File.ReadAllBytes(devmodeFile);
                        ApplyDevModeToPrinterSettings(doc.PrinterSettings, dm);
                        Log("DEVMODE aplicado desde " + devmodeFile + " (" + dm.Length + "b)");
                        // Re-pisar copies + printer name por si SetHdevmode los movio
                        if (!string.IsNullOrEmpty(device)) doc.PrinterSettings.PrinterName = device;
                        if (copies > 0) doc.PrinterSettings.Copies = (short)copies;
                        devModeApplied = true;
                    } catch (Exception dmEx) {
                        Log("DEVMODE load fallo: " + dmEx.Message);
                    }
                }

                _useDevModePaper = devModeApplied;
                if (devModeApplied) {
                    // Respetar la PaperSize/Margins/Orientation que vienen del
                    // DEVMODE configurado. DefaultPageSettings se inicializa
                    // automaticamente desde PrinterSettings al accederlo despues
                    // de SetHdevmode — pero forzamos margins 0 (PrintLayout
                    // dibuja sin sangria propia).
                    doc.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);
                    PaperSize dps = doc.DefaultPageSettings.PaperSize;
                    Log("usando PaperSize del DEVMODE: "
                        + (dps != null ? dps.PaperName + " " + dps.Width + "x" + dps.Height : "<null>")
                        + " landscape=" + doc.DefaultPageSettings.Landscape);
                } else {
                    // Sin DEVMODE custom: el papel lo decidimos nosotros. Primero
                    // uno de la lista del driver que calce con la hoja real (A4,
                    // A3, SRA3...); si ninguno calza, papel a medida (M8.6/m3.8:
                    // antes SIEMPRE se pedia a medida, aun en A4 a 100 %).
                    doc.DefaultPageSettings.Margins = new Margins(0, 0, 0, 0);
                    _driverPapers = ReadDriverPapers(doc.PrinterSettings);
                    float dw = _paperWmm > 0 && _paperHmm > 0 ? _paperWmm : _widthMm;
                    float dh = _paperWmm > 0 && _paperHmm > 0 ? _paperHmm : _heightMm;
                    bool land;
                    doc.DefaultPageSettings.PaperSize = PaperFor(dw, dh, out land);
                    doc.DefaultPageSettings.Landscape = land;
                }

                if (showDialog) {
                    Log("preparing dialog");
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);

                    var dlg = new PrintDialog();
                    dlg.AllowSomePages = false;
                    dlg.AllowSelection = false;
                    dlg.AllowCurrentPage = false;
                    dlg.AllowPrintToFile = false;
                    dlg.UseEXDialog = true;
                    dlg.Document = doc;
                    // PrinterSettings.PrinterName ya esta seteado en doc; el dialog
                    // lo respeta y arranca seleccionada.

                    // ShowDialog() sin owner muchas veces queda detras de la
                    // ventana padre (cuando el helper se spawnea desde Electron
                    // como subproceso). Creamos un Form "fantasma" offscreen y
                    // TopMost que actua de owner: asi el dialog se monta a algo
                    // visible-en-Z-order y aparece al frente del usuario.
                    var owner = new Form {
                        StartPosition = FormStartPosition.Manual,
                        Location = new Point(-32000, -32000),
                        Size = new Size(1, 1),
                        ShowInTaskbar = false,
                        FormBorderStyle = FormBorderStyle.None,
                        Opacity = 0,
                        TopMost = true,
                    };
                    owner.Show();
                    owner.Activate();
                    Log("showing dialog");

                    DialogResult res;
                    try {
                        res = dlg.ShowDialog(owner);
                    } finally {
                        owner.Close();
                        owner.Dispose();
                    }
                    Log("dialog returned " + res);
                    if (res != DialogResult.OK) {
                        Console.Out.WriteLine("OK=0");
                        Console.Out.WriteLine("CANCELED=1");
                        Console.Out.Flush();
                        return 2;
                    }
                    // Si en el dialogo eligio OTRA impresora, los papeles son los
                    // de esa (el codigo de "SRA3" de un driver no vale en otro).
                    if (!_useDevModePaper && doc.PrinterSettings.PrinterName != device) {
                        _driverPapers = ReadDriverPapers(doc.PrinterSettings);
                        float dw2 = _paperWmm > 0 && _paperHmm > 0 ? _paperWmm : _widthMm;
                        float dh2 = _paperWmm > 0 && _paperHmm > 0 ? _paperHmm : _heightMm;
                        bool land2;
                        doc.DefaultPageSettings.PaperSize = PaperFor(dw2, dh2, out land2);
                        doc.DefaultPageSettings.Landscape = land2;
                    }
                }

                // Snapshot del DEVMODE de la impresora ANTES de imprimir.
                // Algunos drivers (HP/Canon/Brother) ignoran el flag "document
                // mode" del PrintDialog y persisten lo que el usuario toca en
                // Preferencias al GLOBAL DEVMODE (level 8) y al per-user
                // DEVMODE (level 9) — eso pisa el default para otras apps Y
                // para Preferencias de Windows. Adobe Reader/Word evitan eso
                // restaurando ambos despues del print.
                string printerName = doc.PrinterSettings.PrinterName;
                byte[] snap8 = null;
                byte[] snap9 = null;
                try {
                    snap8 = CapturePrinterDevMode(printerName, 8);
                    snap9 = CapturePrinterDevMode(printerName, 9);
                    Log("snap L8=" + (snap8 == null ? "null" : snap8.Length + "b")
                       + " L9=" + (snap9 == null ? "null" : snap9.Length + "b"));
                } catch (Exception snapEx) {
                    Log("snapshot fallo: " + snapEx.Message);
                }

                Log("printing " + PagePaths.Count + " page(s)");
                try {
                    doc.Print();
                } finally {
                    try {
                        if (snap8 != null) RestorePrinterDevMode(printerName, 8, snap8);
                        if (snap9 != null) RestorePrinterDevMode(printerName, 9, snap9);
                        Log("devmode restored");
                    } catch (Exception restEx) {
                        Log("restore fallo: " + restEx.Message);
                    }
                }
                Log("doc.Print() returned");

                Console.Out.WriteLine("OK=1");
                Console.Out.WriteLine("DEVICE=" + doc.PrinterSettings.PrinterName);
                Console.Out.WriteLine("COPIES=" + doc.PrinterSettings.Copies);
                Console.Out.Flush();
                return 0;
            } catch (Exception ex) {
                WriteResult(false, ex.Message);
                return 1;
            }
        }

        // Corre el camino con preferencias guardadas (CreateDC). Devuelve su codigo
        // de salida, o null si fallo ANTES de empezar el trabajo y conviene probar
        // por el otro camino (PrintDocument). Si ya se habia llamado a StartDoc, NO
        // se reintenta: el trabajo pudo haber mandado hojas y se imprimiria dos
        // veces. En ese caso se devuelve error (el trabajo ya se cancelo adentro).
        internal static int? RunSavedDevModePath(Func<int> attempt) {
            _createDcStarted = false;
            try {
                return attempt();
            } catch (Exception ex) {
                if (_createDcStarted) {
                    Log("CreateDC path fallo a mitad de trabajo: " + ex.Message + " — NO se reintenta");
                    WriteResult(false, "Se corto el trabajo a mitad (" + ex.Message + ") y se cancelo. No se reintento para no imprimir dos veces: revisa la cola y lo que haya salido antes de volver a imprimir.");
                    return 1;
                }
                Log("CreateDC path fallo: " + ex.Message + " — cayendo a PrintDocument");
                return null;
            }
        }

        // ---------------- PRINT via CreateDC (con DEVMODE custom) ----------------
        // Bypaseamos PrintDocument para evitar el roundtrip via PrinterSettings,
        // que segun driver puede no aplicar paper size / bandeja del DEVMODE
        // guardado. CreateDC le pasa el DEVMODE directo al spooler — el driver
        // imprime con exactamente esas opciones.
        static int PrintViaCreateDC(string deviceName, byte[] devmode, int copiesOverride, string docName) {
            if (devmode == null || devmode.Length == 0) {
                WriteResult(false, "DEVMODE vacio para CreateDC.");
                return 1;
            }

            // Sobreescribir dmCopies en el DEVMODE para reflejar la eleccion
            // del usuario en el modal. Offset 86 (despues de dmDeviceName[32]*2 +
            // dmSpecVersion(2) + dmDriverVersion(2) + dmSize(2) + dmDriverExtra(2)
            // + dmFields(4) + dmOrientation(2) + dmPaperSize(2) + dmPaperLength(2)
            // + dmPaperWidth(2) + dmScale(2) = 86).
            byte[] dm = (byte[])devmode.Clone();
            if (copiesOverride > 0 && dm.Length >= 92) {
                try {
                    short c = (short)Math.Min(copiesOverride, 999);
                    dm[86] = (byte)(c & 0xff);
                    dm[87] = (byte)((c >> 8) & 0xff);
                    // Setear DM_COPIES en dmFields (offset 72).
                    int f = dm[72] | (dm[73] << 8) | (dm[74] << 16) | (dm[75] << 24);
                    f |= DM_COPIES;
                    dm[72] = (byte)(f & 0xff);
                    dm[73] = (byte)((f >> 8) & 0xff);
                    dm[74] = (byte)((f >> 16) & 0xff);
                    dm[75] = (byte)((f >> 24) & 0xff);
                    Log("dmCopies override = " + c);
                } catch (Exception ex) {
                    Log("override copies fallo: " + ex.Message);
                }
            }

            IntPtr pDevMode = Marshal.AllocHGlobal(dm.Length);
            try {
                Marshal.Copy(dm, 0, pDevMode, dm.Length);

                IntPtr hDC = CreateDC("WINSPOOL", deviceName, null, pDevMode);
                if (hDC == IntPtr.Zero) {
                    int err = Marshal.GetLastWin32Error();
                    WriteResult(false, "CreateDC fallo (err=" + err + ").");
                    return 1;
                }

                try {
                    var di = new DOCINFO {
                        cbSize = Marshal.SizeOf(typeof(DOCINFO)),
                        lpszDocName = string.IsNullOrEmpty(docName) ? "PrintLayout" : docName,
                        lpszOutput = null,
                        lpszDatatype = null,
                        fwType = 0,
                    };
                    int jobId = StartDoc(hDC, ref di);
                    if (jobId <= 0) {
                        int err = Marshal.GetLastWin32Error();
                        WriteResult(false, "StartDoc fallo (err=" + err + ").");
                        return 1;
                    }
                    // Desde aca el trabajo ya existe en la cola: si algo revienta,
                    // se cancela este trabajo y NO se reintenta por el otro camino
                    // (ver RunSavedDevModePath), porque podria imprimirse dos veces.
                    _createDcStarted = true;
                    bool docClosed = false;
                    try {
                        // GetDeviceCaps: dimensiones fisicas y offsets de la pagina
                        // en pixeles del driver. El DC tiene origen en el inicio del
                        // area imprimible — para dibujar borde-a-borde, partimos del
                        // negativo del offset.
                        int physW = GetDeviceCaps(hDC, PHYSICALWIDTH);
                        int physH = GetDeviceCaps(hDC, PHYSICALHEIGHT);
                        int offX = GetDeviceCaps(hDC, PHYSICALOFFSETX);
                        int offY = GetDeviceCaps(hDC, PHYSICALOFFSETY);
                        Log("DC: physW=" + physW + " physH=" + physH + " offX=" + offX + " offY=" + offY);

                        using (Graphics g = Graphics.FromHdc(hDC)) {
                            // Importante: el DC de impresora por default tiene
                            // PageUnit=Display (1/100 pulgada), no Pixel. Como
                            // PHYSICALWIDTH/HEIGHT y los offsets vienen en pixeles
                            // del driver, forzamos PageUnit=Pixel para que el
                            // rectangulo represente lo que esperamos.
                            g.PageUnit = GraphicsUnit.Pixel;
                            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            g.SmoothingMode = SmoothingMode.HighQuality;
                            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                            g.CompositingQuality = CompositingQuality.HighQuality;

                            // NO estirar el diseno a toda la hoja: dibujarlo a su
                            // tamano REAL en mm (respetando el corte) y CENTRARLO en la
                            // hoja fisica. Si la hoja es mas grande, el resto queda en
                            // blanco; si es mas chica, se recorta (solo lo que entra).
                            // LOGPIXELSX/Y = DPI del dispositivo → mm a pixeles reales.
                            int dpiX = GetDeviceCaps(hDC, LOGPIXELSX);
                            int dpiY = GetDeviceCaps(hDC, LOGPIXELSY);
                            if (dpiX <= 0) dpiX = 300;
                            if (dpiY <= 0) dpiY = 300;

                            // Si una hoja no se puede mandar o dibujar, se CANCELA el
                            // trabajo entero (AbortDoc) y se devuelve error: antes
                            // salia una hoja en blanco en la pila (o faltaba una) y se
                            // avisaba "Enviado a la impresora".
                            string failMsg = null;
                            for (int pi = 0; pi < PagePaths.Count; pi++) {
                                string pagePath = PagePaths[pi];
                                // Tamano de dibujo de ESTA hoja: PAGE_MM si vino, sino
                                // el global WIDTH_MM/HEIGHT_MM (PDF de tamanos mixtos).
                                float wMm = PageW[pi] > 0 ? PageW[pi] : _widthMm;
                                float hMm = PageH[pi] > 0 ? PageH[pi] : _heightMm;
                                float targetW = wMm / 25.4f * dpiX;
                                float targetH = hMm / 25.4f * dpiY;
                                // El DC tiene origen en el area imprimible; -offX/-offY es
                                // la esquina fisica de la hoja. Centramos ahi el diseno.
                                float drawX = (physW - targetW) / 2f - offX;
                                float drawY = (physH - targetH) / 2f - offY;

                                string hoja = "la hoja " + (pi + 1) + " de " + PagePaths.Count;
                                if (StartPage(hDC) <= 0) {
                                    int err = Marshal.GetLastWin32Error();
                                    Log("StartPage fallo en " + pagePath + " err=" + err);
                                    failMsg = "La impresora no acepto " + hoja + " (err=" + err + ").";
                                    break;
                                }
                                bool drawn = false;
                                try {
                                    byte[] bytes = File.ReadAllBytes(pagePath);
                                    using (var ms = new MemoryStream(bytes))
                                    using (var img = Image.FromStream(ms)) {
                                        RotateImage(img, PageRot[pi]);
                                        g.DrawImage(img, drawX, drawY, targetW, targetH);
                                    }
                                    drawn = true;
                                } catch (Exception drawEx) {
                                    Log("draw fallo: " + drawEx.Message);
                                    failMsg = "No se pudo dibujar " + hoja + " (" + drawEx.Message + ").";
                                }
                                // Hoja sin dibujar: NO se cierra (saldria en blanco);
                                // AbortDoc descarta la que quedo abierta.
                                if (!drawn) break;
                                if (EndPage(hDC) <= 0) {
                                    int err = Marshal.GetLastWin32Error();
                                    Log("EndPage fallo en " + pagePath + " err=" + err);
                                    failMsg = "La impresora no recibio " + hoja + " (err=" + err + ").";
                                    break;
                                }
                            }

                            if (failMsg != null) {
                                docClosed = true;
                                AbortDoc(hDC);
                                WriteResult(false, failMsg + " Se cancelo el trabajo: si llego a salir alguna hoja, descartala y volve a imprimir.");
                                return 1;
                            }
                            docClosed = true;
                            if (EndDoc(hDC) <= 0) {
                                int err = Marshal.GetLastWin32Error();
                                Log("EndDoc fallo err=" + err);
                                WriteResult(false, "La impresora no termino de recibir el trabajo (err=" + err + "). Revisa la cola de impresion antes de volver a imprimir.");
                                return 1;
                            }
                        }
                    } catch {
                        if (!docClosed) {
                            try { AbortDoc(hDC); } catch { }
                        }
                        throw;
                    }

                    Console.Out.WriteLine("OK=1");
                    Console.Out.WriteLine("DEVICE=" + deviceName);
                    Console.Out.WriteLine("COPIES=" + (copiesOverride > 0 ? copiesOverride : 1));
                    Console.Out.Flush();
                    return 0;
                } finally {
                    DeleteDC(hDC);
                }
            } finally {
                Marshal.FreeHGlobal(pDevMode);
            }
        }

        // GDI / spooler P/Invoke para el path CreateDC.
        [DllImport("gdi32.dll", EntryPoint = "CreateDCW", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern IntPtr CreateDC(string lpszDriver, string lpszDevice, string lpszOutput, IntPtr lpInitData);

        [DllImport("gdi32.dll")]
        static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll", EntryPoint = "StartDocW", CharSet = CharSet.Unicode, SetLastError = true)]
        static extern int StartDoc(IntPtr hdc, [In] ref DOCINFO lpdi);

        [DllImport("gdi32.dll", SetLastError = true)]
        static extern int EndDoc(IntPtr hdc);

        [DllImport("gdi32.dll", SetLastError = true)]
        static extern int AbortDoc(IntPtr hdc);

        [DllImport("gdi32.dll", SetLastError = true)]
        static extern int StartPage(IntPtr hdc);

        [DllImport("gdi32.dll", SetLastError = true)]
        static extern int EndPage(IntPtr hdc);

        [DllImport("gdi32.dll")]
        static extern int GetDeviceCaps(IntPtr hdc, int nIndex);

        const int HORZRES = 8;   // ancho del area imprimible en px
        const int VERTRES = 10;  // alto del area imprimible en px
        const int LOGPIXELSX = 88;
        const int LOGPIXELSY = 90;
        const int PHYSICALWIDTH = 110;
        const int PHYSICALHEIGHT = 111;
        const int PHYSICALOFFSETX = 112;
        const int PHYSICALOFFSETY = 113;
        const int DM_COPIES = 0x00000100;

        // Rota la imagen in-place segun grados (0/90/180/270). Otros valores no
        // hacen nada. Usado para la "orientacion automatica" de PDF.
        static void RotateImage(Image img, int deg) {
            if (img == null) return;
            switch (((deg % 360) + 360) % 360) {
                case 90: img.RotateFlip(RotateFlipType.Rotate90FlipNone); break;
                case 180: img.RotateFlip(RotateFlipType.Rotate180FlipNone); break;
                case 270: img.RotateFlip(RotateFlipType.Rotate270FlipNone); break;
            }
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct DOCINFO {
            public int cbSize;
            [MarshalAs(UnmanagedType.LPWStr)] public string lpszDocName;
            [MarshalAs(UnmanagedType.LPWStr)] public string lpszOutput;
            [MarshalAs(UnmanagedType.LPWStr)] public string lpszDatatype;
            public int fwType;
        }

        // ---------------- CONFIGURE mode ----------------
        // Abre el dialogo Preferencias del driver sobre una copia en memoria
        // del DEVMODE. Las elecciones del usuario se aplican SOLO al DEVMODE
        // resultante — el del sistema queda como estaba.
        static int RunConfigure(string deviceName, string devmodeFile) {
            if (string.IsNullOrEmpty(deviceName)) {
                WriteResult(false, "Falta DEVICE para configurar.");
                return 1;
            }

            byte[] inputDm = null;
            if (!string.IsNullOrEmpty(devmodeFile) && File.Exists(devmodeFile)) {
                try { inputDm = File.ReadAllBytes(devmodeFile); }
                catch (Exception ex) { Log("read input devmode fallo: " + ex.Message); }
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            // Owner fantasma TopMost — sin esto el dialog puede aparecer detras
            // de la ventana de Electron.
            var owner = new Form {
                StartPosition = FormStartPosition.Manual,
                Location = new Point(-32000, -32000),
                Size = new Size(1, 1),
                ShowInTaskbar = false,
                FormBorderStyle = FormBorderStyle.None,
                Opacity = 0,
                TopMost = true,
            };
            owner.Show();
            owner.Activate();

            byte[] resultDm = null;
            DocumentPropertiesResult res;
            try {
                res = ShowDocumentProperties(owner.Handle, deviceName, inputDm, out resultDm);
            } finally {
                owner.Close();
                owner.Dispose();
            }

            if (res == DocumentPropertiesResult.Canceled) {
                Console.Out.WriteLine("OK=0");
                Console.Out.WriteLine("CANCELED=1");
                Console.Out.Flush();
                return 2;
            }
            if (res != DocumentPropertiesResult.Ok || resultDm == null) {
                WriteResult(false, "DocumentProperties no devolvio DEVMODE.");
                return 1;
            }

            Console.Out.WriteLine("OK=1");
            Console.Out.WriteLine("DEVMODE_OUT=" + Convert.ToBase64String(resultDm));
            Console.Out.Flush();
            return 0;
        }

        // ---------------- PAGEINFO mode ----------------
        // Devuelve, para el DEVMODE configurado (DEVMODE_FILE) o el default del
        // driver, el tamano fisico de la hoja + area imprimible + margenes +
        // orientacion + duplex. Lo usa la ventana "Imprimir con PrintLayout"
        // para armar las hojas de fotos y mostrar "Hoja: A4 210x297 mm".
        // Todas las medidas en mm.
        static int RunPageInfo(string device, string devmodeFile) {
            if (string.IsNullOrEmpty(device)) {
                WriteResult(false, "Falta DEVICE para pageinfo.");
                return 1;
            }
            byte[] dm = null;
            if (!string.IsNullOrEmpty(devmodeFile) && File.Exists(devmodeFile)) {
                try { dm = File.ReadAllBytes(devmodeFile); } catch (Exception ex) { Log("pageinfo read devmode: " + ex.Message); }
            }
            if (dm == null) {
                try { dm = GetDefaultDevMode(device); } catch (Exception ex) { Log("pageinfo default devmode: " + ex.Message); }
            }

            IntPtr pDevMode = IntPtr.Zero;
            if (dm != null && dm.Length > 0) {
                pDevMode = Marshal.AllocHGlobal(dm.Length);
                Marshal.Copy(dm, 0, pDevMode, dm.Length);
            }
            try {
                IntPtr hDC = CreateDC("WINSPOOL", device, null, pDevMode);
                if (hDC == IntPtr.Zero) {
                    WriteResult(false, "No se pudo abrir la impresora (CreateDC err=" + Marshal.GetLastWin32Error() + ").");
                    return 1;
                }
                try {
                    int dpiX = GetDeviceCaps(hDC, LOGPIXELSX); if (dpiX <= 0) dpiX = 300;
                    int dpiY = GetDeviceCaps(hDC, LOGPIXELSY); if (dpiY <= 0) dpiY = 300;
                    float physWmm = GetDeviceCaps(hDC, PHYSICALWIDTH) / (float)dpiX * 25.4f;
                    float physHmm = GetDeviceCaps(hDC, PHYSICALHEIGHT) / (float)dpiY * 25.4f;
                    float printWmm = GetDeviceCaps(hDC, HORZRES) / (float)dpiX * 25.4f;
                    float printHmm = GetDeviceCaps(hDC, VERTRES) / (float)dpiY * 25.4f;
                    float marginLmm = GetDeviceCaps(hDC, PHYSICALOFFSETX) / (float)dpiX * 25.4f;
                    float marginTmm = GetDeviceCaps(hDC, PHYSICALOFFSETY) / (float)dpiY * 25.4f;

                    // Orientacion + duplex desde el DEVMODE (si lo tenemos). Offsets
                    // DEVMODEW: dmFields=72, dmOrientation=76, dmDuplex=94.
                    string orientation = physWmm > physHmm ? "landscape" : "portrait";
                    int duplex = 0;
                    if (dm != null && dm.Length >= 96) {
                        int fields = dm[72] | (dm[73] << 8) | (dm[74] << 16) | (dm[75] << 24);
                        if ((fields & 0x00000001) != 0) { // DM_ORIENTATION
                            short o = (short)(dm[76] | (dm[77] << 8));
                            orientation = o == 2 ? "landscape" : "portrait";
                        }
                        if ((fields & 0x00001000) != 0) { // DM_DUPLEX
                            short d = (short)(dm[94] | (dm[95] << 8));
                            duplex = d >= 2 ? 1 : 0;
                        }
                    }

                    var ci = CultureInfo.InvariantCulture;
                    Console.Out.WriteLine("OK=1");
                    WriteDevModeSettings(device, dm);
                    Console.Out.WriteLine("PAPER_W_MM=" + physWmm.ToString("0.##", ci));
                    Console.Out.WriteLine("PAPER_H_MM=" + physHmm.ToString("0.##", ci));
                    Console.Out.WriteLine("PRINT_W_MM=" + printWmm.ToString("0.##", ci));
                    Console.Out.WriteLine("PRINT_H_MM=" + printHmm.ToString("0.##", ci));
                    Console.Out.WriteLine("MARGIN_L_MM=" + marginLmm.ToString("0.##", ci));
                    Console.Out.WriteLine("MARGIN_T_MM=" + marginTmm.ToString("0.##", ci));
                    Console.Out.WriteLine("ORIENTATION=" + orientation);
                    Console.Out.WriteLine("DUPLEX=" + duplex);
                    Console.Out.Flush();
                    return 0;
                } finally {
                    DeleteDC(hDC);
                }
            } finally {
                if (pDevMode != IntPtr.Zero) Marshal.FreeHGlobal(pDevMode);
            }
        }

        // ---------------- SETDEFAULT mode ----------------
        // Escribe un DEVMODE como PREDETERMINADO de Windows para esa impresora,
        // para que lo que el usuario configura desde PrintLayout valga tambien
        // en Corel y el resto de los programas.
        //
        // Nivel 9 = defaults del USUARIO actual: no pide administrador y es lo
        // que abren las otras apps al imprimir. Si el driver o la politica no
        // lo aceptan, probamos el nivel 8 (global de la maquina), que SI puede
        // pedir administrador — por eso va segundo y su fallo se informa.
        static int RunSetDefault(string device, string devmodeFile) {
            if (string.IsNullOrEmpty(device)) {
                WriteResult(false, "Falta DEVICE para setdefault.");
                return 1;
            }
            if (string.IsNullOrEmpty(devmodeFile) || !File.Exists(devmodeFile)) {
                WriteResult(false, "No hay configuracion guardada para esta impresora.");
                return 1;
            }
            byte[] dm;
            try {
                dm = File.ReadAllBytes(devmodeFile);
            } catch (Exception ex) {
                WriteResult(false, "No se pudo leer la configuracion: " + ex.Message);
                return 1;
            }
            if (dm == null || dm.Length == 0) {
                WriteResult(false, "La configuracion guardada esta vacia.");
                return 1;
            }

            int err9 = SetPrinterDevMode(device, 9, dm);
            if (err9 == 0) {
                Console.Out.WriteLine("OK=1");
                Console.Out.WriteLine("LEVEL=9");
                Console.Out.Flush();
                return 0;
            }
            Log("SetPrinter L9 fallo " + err9 + ", pruebo L8");
            int err8 = SetPrinterDevMode(device, 8, dm);
            if (err8 == 0) {
                Console.Out.WriteLine("OK=1");
                Console.Out.WriteLine("LEVEL=8");
                Console.Out.Flush();
                return 0;
            }
            // 5 = ERROR_ACCESS_DENIED.
            WriteResult(false, (err9 == 5 || err8 == 5)
                ? "Windows no dio permiso para cambiar la configuracion de esta impresora."
                : "Windows rechazo la configuracion (error " + err9 + "/" + err8 + ").");
            return 1;
        }

        // SetPrinter con PRINTER_INFO_8/9. Devuelve 0 si salio bien, o el codigo
        // de error de Win32.
        static int SetPrinterDevMode(string printerName, int level, byte[] devmode) {
            if (string.IsNullOrEmpty(printerName) || devmode == null || devmode.Length == 0) return -1;
            if (level != 8 && level != 9) return -1;

            IntPtr hPrinter;
            var defs = new PRINTER_DEFAULTS {
                pDatatype = IntPtr.Zero, pDevMode = IntPtr.Zero,
                // L8 toca el default de la maquina y necesita ADMINISTER; L9 es
                // del usuario y alcanza con USE.
                DesiredAccess = level == 8 ? PRINTER_ACCESS_ADMINISTER : PRINTER_ACCESS_USE,
            };
            if (!OpenPrinterEx(printerName, out hPrinter, ref defs)) {
                return Marshal.GetLastWin32Error();
            }
            try {
                IntPtr pDevMode = Marshal.AllocHGlobal(devmode.Length);
                try {
                    Marshal.Copy(devmode, 0, pDevMode, devmode.Length);
                    var info = new PRINTER_INFO_9 { pDevMode = pDevMode };
                    int size = Marshal.SizeOf(typeof(PRINTER_INFO_9));
                    IntPtr pInfo = Marshal.AllocHGlobal(size);
                    try {
                        Marshal.StructureToPtr(info, pInfo, false);
                        if (SetPrinter(hPrinter, level, pInfo, PRINTER_COMMAND_NONE)) return 0;
                        int err = Marshal.GetLastWin32Error();
                        return err == 0 ? -1 : err;
                    } finally {
                        Marshal.FreeHGlobal(pInfo);
                    }
                } finally {
                    Marshal.FreeHGlobal(pDevMode);
                }
            } finally {
                ClosePrinter(hPrinter);
            }
        }

        // ---------------- Lectura legible de un DEVMODE ----------------
        // Papel, calidad y gestion de color tal como quedaron en el DEVMODE.
        // OJO: solo vemos lo que el driver expone en los campos ESTANDAR de
        // DEVMODE. Lo que guarde en su parte privada (dmDriverExtra) no se lee
        // — por eso cada valor sale vacio cuando el driver no lo declara, en
        // vez de inventar un default.
        static void WriteDevModeSettings(string device, byte[] dm) {
            string paperName = "", mediaName = "", qualityName = "", icmName = "", icmOn = "?";
            if (dm != null && dm.Length >= 102) {
                int fields = dm[72] | (dm[73] << 8) | (dm[74] << 16) | (dm[75] << 24);

                // Tamano de hoja: dmFormName (nombre legible) o dmPaperSize.
                if (dm.Length >= 166 && (fields & 0x00010000) != 0) { // DM_FORMNAME
                    paperName = ReadWString(dm, 102, 32);
                }
                if (string.IsNullOrEmpty(paperName) && (fields & 0x00000002) != 0) { // DM_PAPERSIZE
                    short ps = (short)(dm[78] | (dm[79] << 8));
                    paperName = LookupCap(device, DC_PAPERS, DC_PAPERNAMES, 2, ps);
                }

                // Tipo de papel: dmMediaType (offset 196) + nombres del driver.
                if (dm.Length >= 200 && (fields & 0x02000000) != 0) { // DM_MEDIATYPE
                    int mt = dm[196] | (dm[197] << 8) | (dm[198] << 16) | (dm[199] << 24);
                    mediaName = LookupCap(device, DC_MEDIATYPES, DC_MEDIATYPENAMES, 4, mt);
                    if (string.IsNullOrEmpty(mediaName) && mt == 1) mediaName = "Estandar";
                }

                // Calidad: dmPrintQuality (90), negativo = preset; si no, dmYResolution (96).
                if ((fields & 0x00000400) != 0) { // DM_PRINTQUALITY
                    short q = (short)(dm[90] | (dm[91] << 8));
                    if (q == -1) qualityName = "Borrador";
                    else if (q == -2) qualityName = "Baja";
                    else if (q == -3) qualityName = "Media";
                    else if (q == -4) qualityName = "Alta";
                    else if (q > 0) qualityName = q + " ppp";
                }
                if (string.IsNullOrEmpty(qualityName) && dm.Length >= 98 && (fields & 0x00002000) != 0) { // DM_YRESOLUTION
                    short yr = (short)(dm[96] | (dm[97] << 8));
                    if (yr > 0) qualityName = yr + " ppp";
                }

                // Gestion de color: dmICMMethod (188).
                if (dm.Length >= 192 && (fields & 0x00800000) != 0) { // DM_ICMMETHOD
                    int m = dm[188] | (dm[189] << 8) | (dm[190] << 16) | (dm[191] << 24);
                    if (m == 1) { icmName = "apagada"; icmOn = "0"; }
                    else if (m == 2) { icmName = "la maneja Windows"; icmOn = "1"; }
                    else if (m == 3) { icmName = "la maneja el driver"; icmOn = "1"; }
                    else if (m == 4) { icmName = "la maneja la impresora"; icmOn = "1"; }
                }
            }
            Console.Out.WriteLine("PAPER_NAME=" + Sanitize(paperName));
            Console.Out.WriteLine("MEDIA_NAME=" + Sanitize(mediaName));
            Console.Out.WriteLine("QUALITY_NAME=" + Sanitize(qualityName));
            Console.Out.WriteLine("ICM_NAME=" + Sanitize(icmName));
            Console.Out.WriteLine("ICM_ON=" + icmOn);
        }

        static string Sanitize(string s) {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace('\r', ' ').Replace('\n', ' ').Trim();
        }

        // Lee una cadena WCHAR[max] embebida en un DEVMODE, cortando en el \0.
        static string ReadWString(byte[] dm, int offset, int maxChars) {
            var sb = new StringBuilder();
            for (int i = 0; i < maxChars; i++) {
                int o = offset + i * 2;
                if (o + 1 >= dm.Length) break;
                char c = (char)(dm[o] | (dm[o + 1] << 8));
                if (c == '\0') break;
                sb.Append(c);
            }
            return sb.ToString().Trim();
        }

        const int DC_PAPERS = 2;
        const int DC_PAPERNAMES = 16;
        const int DC_MEDIATYPENAMES = 34;
        const int DC_MEDIATYPES = 35;

        [DllImport("winspool.drv", EntryPoint = "DeviceCapabilitiesW", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern int DeviceCapabilities(string pDevice, string pPort, int fwCapability, IntPtr pOutput, IntPtr pDevMode);

        // Busca el nombre que el DRIVER le da a un codigo (tamano de hoja, tipo de
        // papel): pide la lista de codigos y la de nombres — vienen en el mismo
        // orden — y devuelve el nombre del que coincide. "" si no lo encuentra.
        static string LookupCap(string device, int capCodes, int capNames, int codeSize, int code) {
            try {
                int n = DeviceCapabilities(device, null, capCodes, IntPtr.Zero, IntPtr.Zero);
                if (n <= 0) return "";
                int idx = -1;
                IntPtr pc = Marshal.AllocHGlobal(n * codeSize);
                try {
                    if (DeviceCapabilities(device, null, capCodes, pc, IntPtr.Zero) <= 0) return "";
                    for (int i = 0; i < n; i++) {
                        int v = codeSize == 2 ? Marshal.ReadInt16(pc, i * 2) : Marshal.ReadInt32(pc, i * 4);
                        if (v == code) { idx = i; break; }
                    }
                } finally {
                    Marshal.FreeHGlobal(pc);
                }
                if (idx < 0) return "";
                int m = DeviceCapabilities(device, null, capNames, IntPtr.Zero, IntPtr.Zero);
                if (m <= idx) return "";
                IntPtr pn = Marshal.AllocHGlobal(m * 64 * 2);
                try {
                    if (DeviceCapabilities(device, null, capNames, pn, IntPtr.Zero) <= 0) return "";
                    string s = Marshal.PtrToStringUni(IntPtr.Add(pn, idx * 64 * 2), 64);
                    if (s == null) return "";
                    int z = s.IndexOf('\0');
                    if (z >= 0) s = s.Substring(0, z);
                    return s.Trim();
                } finally {
                    Marshal.FreeHGlobal(pn);
                }
            } catch (Exception ex) {
                Log("LookupCap fallo: " + ex.Message);
                return "";
            }
        }

        // DEVMODE default del driver via DocumentProperties(DM_OUT_BUFFER) sin
        // prompt. Devuelve los bytes o null.
        static byte[] GetDefaultDevMode(string device) {
            IntPtr hPrinter;
            if (!OpenPrinter(device, out hPrinter, IntPtr.Zero)) return null;
            try {
                int needed = DocumentProperties(IntPtr.Zero, hPrinter, device, IntPtr.Zero, IntPtr.Zero, 0);
                if (needed <= 0) return null;
                IntPtr pOut = Marshal.AllocHGlobal(needed);
                try {
                    for (int i = 0; i < needed; i++) Marshal.WriteByte(pOut, i, 0);
                    int code = DocumentProperties(IntPtr.Zero, hPrinter, device, pOut, IntPtr.Zero, DM_OUT_BUFFER);
                    if (code != IDOK) return null;
                    byte[] buf = new byte[needed];
                    Marshal.Copy(pOut, buf, 0, needed);
                    return buf;
                } finally {
                    Marshal.FreeHGlobal(pOut);
                }
            } finally {
                ClosePrinter(hPrinter);
            }
        }

        enum DocumentPropertiesResult { Ok, Canceled, Error }

        // DocumentPropertiesW: muestra Preferencias del driver. Si DM_IN_BUFFER
        // esta, parte del DEVMODE proporcionado (asi recordamos la ultima
        // eleccion). Con DM_OUT_BUFFER, escribe el DEVMODE resultante a un
        // buffer que el caller proporciona. fMode = 0 devuelve el size
        // necesario.
        [DllImport("winspool.drv", EntryPoint = "DocumentPropertiesW", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern int DocumentProperties(IntPtr hwnd, IntPtr hPrinter, string pDeviceName, IntPtr pDevModeOutput, IntPtr pDevModeInput, int fMode);

        const int DM_OUT_BUFFER = 2;
        const int DM_IN_PROMPT = 4;
        const int DM_IN_BUFFER = 8;
        const int IDOK = 1;
        const int IDCANCEL = 2;

        static DocumentPropertiesResult ShowDocumentProperties(
            IntPtr ownerHwnd, string deviceName, byte[] inputDm, out byte[] outputDm)
        {
            outputDm = null;
            IntPtr hPrinter;
            if (!OpenPrinter(deviceName, out hPrinter, IntPtr.Zero)) {
                Log("OpenPrinter fallo " + Marshal.GetLastWin32Error());
                return DocumentPropertiesResult.Error;
            }
            try {
                // 1ra llamada: tamano de buffer requerido por el driver.
                int needed = DocumentProperties(ownerHwnd, hPrinter, deviceName, IntPtr.Zero, IntPtr.Zero, 0);
                if (needed <= 0) {
                    Log("DocumentProperties size = " + needed);
                    return DocumentPropertiesResult.Error;
                }

                IntPtr pIn = IntPtr.Zero;
                IntPtr pOut = IntPtr.Zero;
                try {
                    int flags = DM_IN_PROMPT | DM_OUT_BUFFER;
                    // Si tenemos un DEVMODE previo del mismo size, lo pasamos
                    // como input para que el dialog arranque en esas opciones.
                    // Drivers distintos / versiones distintas pueden cambiar el
                    // size — en ese caso, mejor no pasar nada que pasar basura.
                    if (inputDm != null && inputDm.Length == needed) {
                        pIn = Marshal.AllocHGlobal(needed);
                        Marshal.Copy(inputDm, 0, pIn, needed);
                        flags |= DM_IN_BUFFER;
                    }
                    pOut = Marshal.AllocHGlobal(needed);
                    // Cero el buffer para evitar que driver lea basura como
                    // "campos validos" via dmFields antes de poblarlos.
                    for (int i = 0; i < needed; i++) Marshal.WriteByte(pOut, i, 0);

                    int code = DocumentProperties(ownerHwnd, hPrinter, deviceName, pOut, pIn, flags);
                    if (code == IDCANCEL) return DocumentPropertiesResult.Canceled;
                    if (code != IDOK) {
                        Log("DocumentProperties code=" + code + " err=" + Marshal.GetLastWin32Error());
                        return DocumentPropertiesResult.Error;
                    }

                    byte[] buf = new byte[needed];
                    Marshal.Copy(pOut, buf, 0, needed);
                    outputDm = buf;
                    return DocumentPropertiesResult.Ok;
                } finally {
                    if (pIn != IntPtr.Zero) Marshal.FreeHGlobal(pIn);
                    if (pOut != IntPtr.Zero) Marshal.FreeHGlobal(pOut);
                }
            } finally {
                ClosePrinter(hPrinter);
            }
        }

        // Aplica un DEVMODE (bytes) a un PrinterSettings via SetHdevmode.
        // Aloca un HGLOBAL movable con los bytes y se lo pasa; SetHdevmode
        // copia el contenido, asi que despues podemos liberar nuestro handle.
        const uint GMEM_MOVEABLE = 0x0002;

        [DllImport("kernel32.dll")]
        static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);

        static void ApplyDevModeToPrinterSettings(PrinterSettings settings, byte[] devmode) {
            if (settings == null || devmode == null || devmode.Length == 0) return;
            IntPtr hMem = GlobalAlloc(GMEM_MOVEABLE, (UIntPtr)devmode.Length);
            if (hMem == IntPtr.Zero) return;
            IntPtr ptr = GlobalLock(hMem);
            if (ptr == IntPtr.Zero) { GlobalFree(hMem); return; }
            try {
                Marshal.Copy(devmode, 0, ptr, devmode.Length);
            } finally {
                GlobalUnlock(hMem);
            }
            try {
                settings.SetHdevmode(hMem);
            } catch (Exception ex) {
                Log("SetHdevmode fallo: " + ex.Message);
            } finally {
                // SetHdevmode copia los bytes internamente — el handle ya no
                // se necesita.
                try { GlobalFree(hMem); } catch { }
            }
        }

        // ---------------- Eleccion del papel sin preferencias guardadas ----------------
        // Un papel de la lista del driver, en el formato que usa la eleccion (pura,
        // sin driver: asi se prueba sola).
        internal struct PaperCand {
            public string Name;
            public int RawKind;   // dmPaperSize: 1..255 estandar, 256 = a medida, >256 del driver
            public int WHi;       // ancho en centesimas de pulgada (como PaperSize)
            public int HHi;       // alto
            public bool Rotated;  // variante "girada" (A4 Rotated...): se evita
        }

        const float PAPER_TOL_MM = 0.5f;
        const int DMPAPER_USER = 256;

        // Busca en la lista del driver un papel que calce con wMm x hMm a +-0,5 mm,
        // derecho (landscape=false) o cruzado (landscape=true: la hoja va apaisada).
        // Devuelve el indice o -1 si ninguno calza. Preferencias, en orden:
        //   1) los estandar (A4, A3...: dmPaperSize 1..255) antes que los propios del
        //      driver (SRA3, 12x18...) — la Ricoh tiene ademas "Tamano papel
        //      personal.1..10" (huecos a medida, hoy en 210x297) que NO deben ganarle
        //      al A4 de verdad;
        //   2) nunca el "a medida" (256) ni los de tamano 0;
        //   3) las variantes "Rotated" al final (la orientacion la damos nosotros);
        //   4) el que menos se aleja; a igualdad, el primero de la lista.
        internal static int PickPaper(IList<PaperCand> list, float wMm, float hMm, out bool landscape) {
            landscape = false;
            if (list == null || wMm <= 0 || hMm <= 0) return -1;
            int best = -1;
            float bestScore = float.MaxValue;
            bool bestLand = false;
            for (int i = 0; i < list.Count; i++) {
                PaperCand c = list[i];
                if (c.RawKind <= 0 || c.RawKind == DMPAPER_USER || c.WHi <= 0 || c.HHi <= 0) continue;
                float pw = c.WHi * 0.254f, ph = c.HHi * 0.254f;
                int clase = c.Rotated ? 2 : (c.RawKind < DMPAPER_USER ? 0 : 1);
                for (int cruz = 0; cruz < 2; cruz++) {
                    float tw = cruz == 0 ? wMm : hMm;
                    float th = cruz == 0 ? hMm : wMm;
                    float dw = Math.Abs(pw - tw), dh = Math.Abs(ph - th);
                    if (dw > PAPER_TOL_MM + 0.001f || dh > PAPER_TOL_MM + 0.001f) continue;
                    // Derecho antes que cruzado si los dos calzan (hoja cuadrada).
                    float score = clase * 1000f + (dw + dh) + cruz * 0.0001f;
                    if (score < bestScore) { bestScore = score; best = i; bestLand = cruz == 1; }
                }
            }
            if (best >= 0) landscape = bestLand;
            return best;
        }

        // Papeles que ofrece el driver (los mismos objetos PaperSize, para que al
        // usarlos vaya su dmPaperSize de verdad y no un tamano a medida).
        static List<PaperSize> _driverPaperObjs = new List<PaperSize>();
        static List<PaperCand> _driverPapers = null;

        internal static List<PaperCand> ReadDriverPapers(PrinterSettings ps) {
            var cands = new List<PaperCand>();
            _driverPaperObjs = new List<PaperSize>();
            try {
                foreach (PaperSize p in ps.PaperSizes) {
                    string kind = p.Kind.ToString();
                    string name = p.PaperName ?? "";
                    cands.Add(new PaperCand {
                        Name = name,
                        RawKind = p.RawKind,
                        WHi = p.Width,
                        HHi = p.Height,
                        Rotated = kind.EndsWith("Rotated", StringComparison.OrdinalIgnoreCase)
                            || name.IndexOf("rotated", StringComparison.OrdinalIgnoreCase) >= 0
                            || name.IndexOf("girad", StringComparison.OrdinalIgnoreCase) >= 0,
                    });
                    _driverPaperObjs.Add(p);
                }
            } catch (Exception ex) {
                Log("no se pudo leer la lista de papeles del driver: " + ex.Message);
            }
            return cands;
        }

        // El papel a pedirle al driver para una hoja de wMm x hMm: el de su lista
        // que calce o, si ninguno, uno a medida de ESA medida.
        static PaperSize PaperFor(float wMm, float hMm, out bool landscape) {
            landscape = false;
            int idx = PickPaper(_driverPapers, wMm, hMm, out landscape);
            if (idx >= 0 && idx < _driverPaperObjs.Count) {
                PaperSize p = _driverPaperObjs[idx];
                Log("papel " + wMm.ToString("0.#", CultureInfo.InvariantCulture) + "x" + hMm.ToString("0.#", CultureInfo.InvariantCulture)
                    + " mm -> del driver: " + p.PaperName + " (" + p.RawKind + ")" + (landscape ? " apaisado" : ""));
                return p;
            }
            landscape = false;
            PaperSize custom = MakePaperSize(wMm, hMm);
            Log("papel " + wMm.ToString("0.#", CultureInfo.InvariantCulture) + "x" + hMm.ToString("0.#", CultureInfo.InvariantCulture)
                + " mm -> ninguno del driver calza: a medida " + custom.PaperName);
            return custom;
        }

        static PaperSize MakePaperSize(float wMm, float hMm) {
            // PaperSize en System.Drawing usa centesimas de pulgada.
            int widthHi = (int)Math.Round(wMm / 25.4f * 100f);
            int heightHi = (int)Math.Round(hMm / 25.4f * 100f);
            // Algunos drivers usan el "PaperName" para detectar tamanos custom;
            // PaperName "Custom..." dispara el flag de custom size en la mayoria.
            return new PaperSize("PrintLayout " + widthHi + "x" + heightHi, widthHi, heightHi);
        }

        static void OnQueryPageSettings(object sender, QueryPageSettingsEventArgs e) {
            // Margenes siempre 0 — PrintLayout dibuja exactamente lo que se
            // imprime, sin que el driver agregue su sangria.
            e.PageSettings.Margins = new Margins(0, 0, 0, 0);

            if (_useDevModePaper) {
                // Con DEVMODE custom: respetamos PaperSize/Orientation del
                // driver. e.PageSettings ya hereda de DefaultPageSettings (que
                // a su vez sale del PrinterSettings post-SetHdevmode), asi que
                // no hace falta tocar nada mas.
                return;
            }

            // Sin DEVMODE custom: el papel lo decide PrintLayout. Con PAPER_MM (la
            // hoja real, sin el ajuste %) va ese para todas las hojas; sin el
            // (llamador viejo), el PAGE_MM de cada hoja o WIDTH_MM/HEIGHT_MM. En
            // los dos casos se usa el papel del driver que calce (A4, SRA3...) y
            // recien si ninguno calza, uno a medida. El DIBUJO no cambia: va a
            // PAGE_MM/WIDTH_MM (con el ajuste %) centrado, ver OnPrintPage.
            float wMm, hMm;
            if (_paperWmm > 0 && _paperHmm > 0) {
                wMm = _paperWmm; hMm = _paperHmm;
            } else {
                wMm = (_pageIdx < PageW.Count && PageW[_pageIdx] > 0) ? PageW[_pageIdx] : _widthMm;
                hMm = (_pageIdx < PageH.Count && PageH[_pageIdx] > 0) ? PageH[_pageIdx] : _heightMm;
            }
            bool land;
            e.PageSettings.PaperSize = PaperFor(wMm, hMm, out land);
            e.PageSettings.Landscape = land;
        }

        static void OnPrintPage(object sender, PrintPageEventArgs e) {
            if (_pageIdx >= PagePaths.Count) {
                e.HasMorePages = false;
                return;
            }
            // Cargar el PNG en memoria y cerrar el handle del archivo enseguida,
            // asi el tmpdir es borrable por el main de Electron al terminar.
            byte[] bytes = File.ReadAllBytes(PagePaths[_pageIdx]);
            using (var ms = new MemoryStream(bytes))
            using (var img = Image.FromStream(ms)) {
                RotateImage(img, _pageIdx < PageRot.Count ? PageRot[_pageIdx] : 0);
                e.Graphics.InterpolationMode = InterpolationMode.HighQualityBicubic;
                e.Graphics.SmoothingMode = SmoothingMode.HighQuality;
                e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
                e.Graphics.CompositingQuality = CompositingQuality.HighQuality;
                // Igual criterio que el camino CreateDC: NO estirar a la hoja.
                // Dibujar el diseno a su tamano REAL en mm y centrarlo. PageUnit
                // default = Display (1/100 pulgada), por eso mm→1/100" = /25.4*100.
                float wMm = PageW[_pageIdx] > 0 ? PageW[_pageIdx] : _widthMm;
                float hMm = PageH[_pageIdx] > 0 ? PageH[_pageIdx] : _heightMm;
                float targetW = wMm / 25.4f * 100f;
                float targetH = hMm / 25.4f * 100f;
                // Con OriginAtMargins=false el origen del Graphics esta en la
                // esquina del AREA IMPRIMIBLE, no en la de la hoja. Si no
                // restamos el margen duro, el diseno queda corrido hacia
                // abajo-derecha y lo que no entra se corta TODO de un lado.
                // Restandolo queda centrado en la hoja FISICA, igual que la
                // vista previa y que el camino CreateDC.
                float hardX = e.PageSettings.HardMarginX;
                float hardY = e.PageSettings.HardMarginY;
                float drawX = e.PageBounds.Left + (e.PageBounds.Width - targetW) / 2f - hardX;
                float drawY = e.PageBounds.Top + (e.PageBounds.Height - targetH) / 2f - hardY;
                e.Graphics.DrawImage(img, drawX, drawY, targetW, targetH);
            }
            _pageIdx++;
            e.HasMorePages = _pageIdx < PagePaths.Count;
        }

        // Log a stderr de forma defensiva: en winexe sin consola adjunta,
        // Console.Error puede tirar "Invalid handle". Si falla, no romper.
        static void Log(string msg) {
            try {
                Console.Error.WriteLine("[helper] " + msg);
            } catch {
                // ignore
            }
        }

        // ---------------- Win32 P/Invoke para snapshot/restore del DEVMODE ----------------
        // El comportamiento esperado del PrintDialog en document mode es que
        // los settings que el usuario toque no persistan al sistema. Algunos
        // drivers ignoran ese flag y escriben al system DEVMODE igual.
        // Adobe Reader / Word evitan esto haciendo snapshot+restore del system
        // DEVMODE antes/despues del print job.
        //
        // GetPrinter level 2 devuelve PRINTER_INFO_2 con un puntero a DEVMODE.
        // Copiamos esos bytes a un array gestionado, dejamos imprimir, y
        // despues SetPrinter level 2 con el DEVMODE original lo restaura.

        [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);

        // Misma API, pero pidiendo un nivel de acceso concreto: SetPrinter L9
        // necesita USE y L8 necesita ADMINISTER.
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct PRINTER_DEFAULTS {
            public IntPtr pDatatype;
            public IntPtr pDevMode;
            public int DesiredAccess;
        }

        [DllImport("winspool.drv", EntryPoint = "OpenPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool OpenPrinterEx(string pPrinterName, out IntPtr phPrinter, ref PRINTER_DEFAULTS pDefault);

        [DllImport("winspool.drv", EntryPoint = "ClosePrinter", SetLastError = true)]
        static extern bool ClosePrinter(IntPtr hPrinter);

        [DllImport("winspool.drv", EntryPoint = "GetPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool GetPrinter(IntPtr hPrinter, int Level, IntPtr pPrinter, int cbBuf, out int pcbNeeded);

        [DllImport("winspool.drv", EntryPoint = "SetPrinterW", SetLastError = true, CharSet = CharSet.Unicode)]
        static extern bool SetPrinter(IntPtr hPrinter, int Level, IntPtr pPrinter, int Command);

        const int PRINTER_ACCESS_USE = 0x00000008;
        const int PRINTER_ACCESS_ADMINISTER = 0x00000004;
        const int PRINTER_COMMAND_NONE = 0;

        // Offset del puntero pDevMode dentro de PRINTER_INFO_2W (Unicode).
        // PRINTER_INFO_2W layout (LP* = IntPtr en 64-bit):
        //   LPWSTR pServerName, pPrinterName, pShareName, pPortName, pDriverName,
        //   pComment, pLocation; LPDEVMODE pDevMode; LPWSTR pSepFile, pPrintProcessor,
        //   pDatatype, pParameters; PSECURITY_DESCRIPTOR pSecurityDescriptor;
        //   DWORD Attributes, Priority, DefaultPriority, StartTime, UntilTime, Status,
        //         cJobs, AveragePPM;
        // En lugar de hardcodear el offset, usamos OpenPrinter + GetPrinter, leemos
        // el blob y extraemos el campo pDevMode por offset calculado.
        //
        // Mucho mas robusto y simple: usar el helper de System.Drawing.Printing
        // para obtener un IntPtr a DEVMODE via .NET. PrinterSettings.GetHdevmode()
        // devuelve un HGLOBAL al DEVMODE del sistema para esa impresora.
        // — eso es lo que usamos.

        [DllImport("kernel32.dll")]
        static extern IntPtr GlobalLock(IntPtr hMem);

        [DllImport("kernel32.dll")]
        static extern bool GlobalUnlock(IntPtr hMem);

        [DllImport("kernel32.dll")]
        static extern uint GlobalSize(IntPtr hMem);

        [DllImport("kernel32.dll", SetLastError = true)]
        static extern bool GlobalFree(IntPtr hMem);

        // Captura el DEVMODE de la impresora indicada via GetPrinter level
        // 8 (global) o 9 (per-user). PRINTER_INFO_8/9 son struct identicos
        // — un solo puntero pDevMode al inicio. Devuelve null si no hay
        // DEVMODE configurado en ese nivel (caso comun para L8 en limpio).
        // Marker byte[0] = "habia, pero null" — al restaurar borraremos.
        static byte[] CapturePrinterDevMode(string printerName, int level) {
            if (string.IsNullOrEmpty(printerName)) return null;
            if (level != 8 && level != 9) return null;
            IntPtr hPrinter;
            if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) return null;
            try {
                int needed;
                GetPrinter(hPrinter, level, IntPtr.Zero, 0, out needed);
                if (needed <= 0) return new byte[0];
                IntPtr pInfo = Marshal.AllocHGlobal(needed);
                try {
                    int got;
                    if (!GetPrinter(hPrinter, level, pInfo, needed, out got)) {
                        return new byte[0];
                    }
                    // PRINTER_INFO_8 y _9 = { LPDEVMODE pDevMode } — un solo puntero.
                    IntPtr pDevMode = Marshal.ReadIntPtr(pInfo);
                    if (pDevMode == IntPtr.Zero) return new byte[0];
                    // dmSize en DEVMODEW: offset 32*2 + 4 = 68; dmDriverExtra en 70.
                    short dmSize = Marshal.ReadInt16(pDevMode, 32 * 2 + 4);
                    short dmDriverExtra = Marshal.ReadInt16(pDevMode, 32 * 2 + 6);
                    int total = dmSize + dmDriverExtra;
                    if (total <= 0) return new byte[0];
                    byte[] buf = new byte[total];
                    Marshal.Copy(pDevMode, buf, 0, total);
                    return buf;
                } finally {
                    Marshal.FreeHGlobal(pInfo);
                }
            } finally {
                ClosePrinter(hPrinter);
            }
        }

        // Restaura el DEVMODE de la impresora usando SetPrinter level 9
        // (per-user defaults). Level 9 NO requiere admin — afecta solo los
        // defaults del usuario actual, que es exactamente lo que las otras
        // apps abren al imprimir. PRINTER_INFO_9 = { LPDEVMODE pDevMode }.
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct PRINTER_INFO_9 {
            public IntPtr pDevMode;
        }

        static void RestorePrinterDevMode(string printerName, int level, byte[] devmode) {
            if (string.IsNullOrEmpty(printerName) || devmode == null) return;
            if (level != 8 && level != 9) return;

            IntPtr hPrinter;
            if (!OpenPrinter(printerName, out hPrinter, IntPtr.Zero)) {
                Log("OpenPrinter fallo " + Marshal.GetLastWin32Error());
                return;
            }
            try {
                IntPtr pDevMode = IntPtr.Zero;
                if (devmode.Length > 0) {
                    pDevMode = Marshal.AllocHGlobal(devmode.Length);
                    Marshal.Copy(devmode, 0, pDevMode, devmode.Length);
                }
                try {
                    // PRINTER_INFO_8 y _9 ambos = { LPDEVMODE pDevMode }.
                    var info = new PRINTER_INFO_9 { pDevMode = pDevMode };
                    int size = Marshal.SizeOf(typeof(PRINTER_INFO_9));
                    IntPtr pInfo = Marshal.AllocHGlobal(size);
                    try {
                        Marshal.StructureToPtr(info, pInfo, false);
                        if (!SetPrinter(hPrinter, level, pInfo, PRINTER_COMMAND_NONE)) {
                            int err = Marshal.GetLastWin32Error();
                            Log("SetPrinter L" + level + " fallo " + err);
                        }
                    } finally {
                        Marshal.FreeHGlobal(pInfo);
                    }
                } finally {
                    if (pDevMode != IntPtr.Zero) Marshal.FreeHGlobal(pDevMode);
                }
            } finally {
                ClosePrinter(hPrinter);
            }
        }

        static void WriteResult(bool ok, string error) {
            Console.Out.WriteLine("OK=" + (ok ? "1" : "0"));
            if (!ok && !string.IsNullOrEmpty(error)) {
                // Sanitizar newlines del mensaje para no romper el formato.
                Console.Out.WriteLine("ERROR=" + error.Replace('\n', ' ').Replace('\r', ' '));
            }
            Console.Out.Flush();
        }
    }
}
