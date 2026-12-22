/* Vercel entry: every /api/... request is handled by the Express app in server.js.
   The website itself (public/index.html) is served directly by Vercel. */
const { app } = require("../server");
module.exports = app;
