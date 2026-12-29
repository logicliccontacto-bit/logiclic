// Entry point serverless para Vercel: envuelve la app de Express de server.js.
// En Render/local, server.js se corre directo (`node server.js`) y no pasa por aqui.
const app = require('../server.js');
const { initDatabase } = require('../database.js');

let ready = null;

module.exports = async (req, res) => {
  if (!ready) {
    ready = initDatabase().catch((err) => {
      ready = null; // Permite reintentar en la siguiente invocacion si fallo
      throw err;
    });
  }
  try {
    await ready;
  } catch (err) {
    console.error('Failed to initialize database:', err.message);
    res.statusCode = 500;
    res.end('Database initialization error');
    return;
  }
  return app(req, res);
};
