// Pruebas del PrintHelper que no necesitan imprimir. Se compila JUNTO con
// ../PrintHelper.cs (csc /main:PrintLayoutHelperTests.TestMain) desde
// electron/__tests__/helperPapel.test.cjs. No va en el instalador.
//
// 1) Eleccion del papel sin preferencias guardadas (M8.6 / m3.8): con la lista
//    REAL de papeles de la Ricoh MP C8003 PCL 6 (copiada de PrinterSettings.
//    PaperSizes el 22/12/2026), A4 tiene que dar A4 (y no "Tamano papel
//    personal.1", que tambien mide 210x297), SRA3 tiene que dar SRA3, cruzado =
//    apaisado, y una medida que no existe = ninguno (a medida).
// 2) Si el camino con preferencias guardadas revienta DESPUES de StartDoc, no se
//    reintenta por el otro camino (saldria dos veces).
// 3) Opcional, solo lectura: si esta PC tiene la cola de la Ricoh, la lista
//    sale del driver de verdad (no imprime nada).
using System;
using System.Collections.Generic;
using System.Drawing.Printing;
using System.IO;
using PrintLayoutHelper;

namespace PrintLayoutHelperTests {
    static class TestMain {
        static int ok = 0, mal = 0;

        static void Check(string nombre, bool cond, string extra) {
            if (cond) { ok++; Console.WriteLine("  OK    " + nombre); }
            else { mal++; Console.WriteLine("  FALLA " + nombre + "  " + (extra ?? "")); }
        }

        static Program.PaperCand P(string name, int raw, int wHi, int hHi, bool rotated = false) {
            return new Program.PaperCand { Name = name, RawKind = raw, WHi = wHi, HHi = hHi, Rotated = rotated };
        }

        // Lista real de la Ricoh MP C8003 PCL 6 (en el mismo orden que la da el driver).
        static List<Program.PaperCand> Ricoh() {
            var l = new List<Program.PaperCand> {
                P("12\" x 18\"", 512, 1201, 1799),
                P("11\" x 17\"", 17, 1100, 1700),
                P("Legal (8,5\" x 14\")", 5, 850, 1400),
                P("Letter (8,5\" x 11\")", 1, 850, 1100),
                P("Executive (7,25\"x10,5\")", 7, 725, 1050),
                P("5,5\" x 8,5\"", 6, 550, 850),
                P("A3 (297 x 420 mm)", 8, 1169, 1654),
                P("A4 (210 x 297 mm)", 9, 827, 1169),
                P("A5 (148 x 210 mm)", 11, 585, 827),
                P("A6 (105 x 148 mm)", 70, 413, 585),
                P("B4 JIS (257 x 364 mm)", 12, 1012, 1433),
                P("B5 JIS (182 x 257 mm)", 13, 717, 1012),
                P("8K (267 x 390 mm)", 520, 1051, 1535),
                P("13\" x 19,2\"", 525, 1300, 1920),
                P("12,6\" x 18,5\"", 528, 1260, 1850),
                P("13\" x 18\"", 529, 1300, 1800),
                P("SRA3 (320 x 450 mm)", 530, 1260, 1772),
                P("SRA4 (225 x 320 mm)", 531, 886, 1260),
                P("Tamano papel personal.", 256, 827, 1169),
            };
            for (int i = 1; i <= 10; i++) l.Add(P("Tamano papel personal." + i + "(210,0 x 297,0 mm)", 256 + i, 827, 1169));
            return l;
        }

        static string Pick(IList<Program.PaperCand> l, float w, float h) {
            bool land;
            int i = Program.PickPaper(l, w, h, out land);
            return i < 0 ? "(a medida)" : l[i].Name + (land ? " apaisado" : "");
        }

        static int Main() {
            var r = Ricoh();
            Console.WriteLine("\n1) Papel sin preferencias guardadas (lista real de la Ricoh)");
            Check("A4 210x297 -> A4", Pick(r, 210, 297) == "A4 (210 x 297 mm)", Pick(r, 210, 297));
            Check("A4 no cae en 'Tamano papel personal' (miden igual)", !Pick(r, 210, 297).StartsWith("Tamano"), Pick(r, 210, 297));
            Check("A4 cruzado 297x210 -> A4 apaisado", Pick(r, 297, 210) == "A4 (210 x 297 mm) apaisado", Pick(r, 297, 210));
            Check("A3 297x420 -> A3", Pick(r, 297, 420) == "A3 (297 x 420 mm)", Pick(r, 297, 420));
            Check("SRA3 320x450 -> SRA3", Pick(r, 320, 450) == "SRA3 (320 x 450 mm)", Pick(r, 320, 450));
            Check("SRA3 cruzado 450x320 -> SRA3 apaisado", Pick(r, 450, 320) == "SRA3 (320 x 450 mm) apaisado", Pick(r, 450, 320));
            Check("medio mm de diferencia todavia calza (210,4x296,6)", Pick(r, 210.4f, 296.6f) == "A4 (210 x 297 mm)", Pick(r, 210.4f, 296.6f));
            Check("1 mm de diferencia ya no (211x297)", Pick(r, 211, 297) == "(a medida)", Pick(r, 211, 297));
            Check("322x472 (no hay) -> a medida", Pick(r, 322, 472) == "(a medida)", Pick(r, 322, 472));
            // Lo que pasaba con el ajuste de tamano: la medida agrandada 100,4 % ya no
            // es A4 y terminaba a medida. Por eso se manda la hoja REAL aparte.
            Check("A4 agrandado 100,4 % (210,84x298,19) NO calza: por eso va PAPER_MM sin ajuste",
                Pick(r, 210.84f, 298.19f) == "(a medida)", Pick(r, 210.84f, 298.19f));
            Check("cuadrado: derecho, no apaisado", Pick(new List<Program.PaperCand> { P("Q", 300, 1000, 1000) }, 254, 254) == "Q", "");
            var conGirado = new List<Program.PaperCand> { P("A4 Rotated", 77, 1169, 827, true), P("A4", 9, 827, 1169) };
            Check("entre 'A4 Rotated' y A4 apaisado, gana A4 apaisado", Pick(conGirado, 297, 210) == "A4 apaisado", Pick(conGirado, 297, 210));
            var soloPersonal = new List<Program.PaperCand> { P("Tamano papel personal.", 256, 827, 1169) };
            Check("el 'a medida' del driver (256) nunca se elige", Pick(soloPersonal, 210, 297) == "(a medida)", Pick(soloPersonal, 210, 297));
            Check("lista vacia -> a medida", Pick(new List<Program.PaperCand>(), 210, 297) == "(a medida)", "");
            Check("sin lista -> a medida", Pick(null, 210, 297) == "(a medida)", "");
            Check("medida invalida -> a medida", Pick(r, 0, 297) == "(a medida)", "");

            Console.WriteLine("\n2) Falla a mitad de trabajo con preferencias guardadas: no se reintenta");
            var stdout = Console.Out;
            {
                var sw = new StringWriter();
                Console.SetOut(sw);
                int? res = Program.RunSavedDevModePath(() => { throw new InvalidOperationException("antes de StartDoc"); });
                Console.SetOut(stdout);
                Check("falla ANTES de empezar: se prueba el otro camino (null)", !res.HasValue, res.HasValue ? res.Value.ToString() : "null");
                Check("y no escribe un resultado (lo escribe el otro camino)", sw.ToString().Length == 0, sw.ToString());
            }
            {
                var sw = new StringWriter();
                Console.SetOut(sw);
                int llamadas = 0;
                int? res = Program.RunSavedDevModePath(() => {
                    llamadas++;
                    Program._createDcStarted = true; // ya se llamo a StartDoc
                    throw new InvalidOperationException("se rompio en la hoja 2");
                });
                Console.SetOut(stdout);
                string o = sw.ToString();
                Check("falla DESPUES de StartDoc: devuelve error (1), no reintenta", res.HasValue && res.Value == 1, res.HasValue ? res.Value.ToString() : "null");
                Check("una sola vez", llamadas == 1, llamadas.ToString());
                Check("responde OK=0 con el motivo", o.Contains("OK=0") && o.Contains("ERROR=") && o.Contains("se rompio en la hoja 2"), o);
                Check("y avisa que no se reintento para no imprimir dos veces", o.Contains("dos veces"), o);
            }
            {
                int? res = Program.RunSavedDevModePath(() => 0);
                Check("sin fallas devuelve lo del camino (0)", res.HasValue && res.Value == 0, "");
                Check("y la marca arranca apagada en cada intento", Program.RunSavedDevModePath(() => { throw new Exception("x"); }) == null, "");
            }

            Console.WriteLine("\n3) Driver real (solo lectura, no imprime)");
            string cola = null;
            foreach (string n in PrinterSettings.InstalledPrinters) {
                if (n.IndexOf("C8003 PCL 6", StringComparison.OrdinalIgnoreCase) >= 0) { cola = n; break; }
            }
            if (cola == null) {
                Console.WriteLine("  (no esta la cola de la Ricoh en esta PC: se saltea)");
            } else {
                var ps = new PrinterSettings { PrinterName = cola };
                var real = Program.ReadDriverPapers(ps);
                Check("'" + cola + "': A4 -> A4 del driver", Pick(real, 210, 297).StartsWith("A4"), Pick(real, 210, 297));
                Check("'" + cola + "': SRA3 -> SRA3 del driver", Pick(real, 320, 450).StartsWith("SRA3"), Pick(real, 320, 450));
                Check("'" + cola + "': A3 apaisado", Pick(real, 420, 297).StartsWith("A3") && Pick(real, 420, 297).EndsWith("apaisado"), Pick(real, 420, 297));
            }

            Console.WriteLine("\nPrintHelperTests: " + ok + " OK, " + mal + " fallas");
            return mal == 0 ? 0 : 1;
        }
    }
}
