import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { conectarGuardarYa } from './lib/guardarYa.js';

// Al salir de la app, guardar en el momento lo que esperaba el auto-guardado.
conectarGuardarYa();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
