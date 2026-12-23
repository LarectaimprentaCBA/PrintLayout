import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { instalarVentanasDeArchivos } from './lib/ventanaArchivos.js';

// Las ventanas de elegir archivo recuerdan su última carpeta (ver ventanaArchivos.js).
instalarVentanasDeArchivos();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
