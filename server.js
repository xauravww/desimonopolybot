import { createRequire } from "module";
const require = createRequire(import.meta.url);
import { fileURLToPath } from "url";
const { NewMessage } = require("telegram/events");
const { CallbackQuery } = require("telegram/events/CallbackQuery.js");

import graphApiRouters from "./routers/graph-api.js";
import path from "path";
import "./client-init.js";
import { client, connectClient } from "./client-init.js";
import { eventPrint } from "./controllers/msgs.js";
import { handleSongSelection } from "./controllers/Functions/yt2mp3/song.js";
import { handleToolConfirmation } from "./controllers/Functions/classify-ai.js";
import { handleFullContent, handleLinksOnly, handleAnalyzeUrl } from "./controllers/Functions/url-analyzer.js";
import { handleUrlSummarize } from "./controllers/Functions/url-summarizer.js";
import { handleUrlRead } from "./controllers/Functions/url-handler.js";
import { handleMonopolyCallback } from "./controllers/Functions/monopoly/handler.js";
const express = require("express");
const app = express();
import bodyParser from "body-parser";
app.use(bodyParser.json());
app.use("/", graphApiRouters);


const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use("/img", express.static(path.join(__dirname, "img_for_handler")));

import { job } from "./cron.js";
import { inlineQueryHandler } from "./controllers/Functions/inline-query.js";


job.start();

inlineQueryHandler()



;(async function run() {
  connectClient();

  client.addEventHandler(async (event) => {
    await eventPrint(event);
  }, new NewMessage({}));


  // Register the button callback handler
  client.addEventHandler(handleSongSelection, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('select-song') || callbackData.startsWith('next-page') || callbackData.startsWith('prev-page');
  }}));

  // Register tool confirmation callback handler
  client.addEventHandler(handleToolConfirmation, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('tool-confirm-') || callbackData.startsWith('tool-cancel-');
  }}));

  // Register Desi Monopoly inline button handler
  client.addEventHandler(handleMonopolyCallback, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('mp:');
  }}));

  // Register URL analyzer & reader callback handlers (moved outside handleToolConfirmation)
  client.addEventHandler(handleFullContent, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('full_content:');
  }}));
  client.addEventHandler(handleLinksOnly, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('links_only:');
  }}));
  client.addEventHandler(handleUrlRead, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('read_url:');
  }}));
  client.addEventHandler(handleAnalyzeUrl, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('analyze_url:');
  }}));
  client.addEventHandler(handleUrlSummarize, new CallbackQuery({ func: (event) => {
    const callbackData = event.query.data.toString();
    return callbackData.startsWith('summarize_url:');
  }}));
})();

app.get("/", (req, res) => {
  res.send("I am working properly");
});

app.use('/.well-known/acme-challenge', express.static(path.join(__dirname, 'public/.well-known/acme-challenge')));

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server started on port ${PORT}`);
});

// Export for Vercel
export default app;
