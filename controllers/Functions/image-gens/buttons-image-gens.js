import { client } from "../../../client-init.js";
import path from "path";
import { fileURLToPath } from "url";
import { Button } from "telegram/tl/custom/button.js";
import { CallbackQuery } from "telegram/events/CallbackQuery.js";
import { generateImage4} from "./fast-gen.js";

import { genImage2 } from "./speed-gen.js";
import { genImage4 } from "./replicate-gen.js";

import { Api } from "telegram";
import { songDownloader } from "../yt2mp3/song.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Global variable to hold all chat-related data
const globalchat = {};

// Predefined styles for image generation
const predefinedStyles = [
  "Cyberpunk", "Anime", "Old Drawing", "Renaissance Painting",
  "Cartoon", "Cute Creature", "Abstract Painting", "Dark",
  "Fantasy", "3D Origami", "3D Hologram", "Pop Art",
  "Pixel World", "Manga", "Fantasy World", "Vintage"
];

// Function to create style selection buttons
function createStyleButtons(userId) {
  const buttons = [];
  for (let i = 0; i < predefinedStyles.length; i += 4) {
    const row = predefinedStyles.slice(i, i + 4).map(style =>
      Button.inline(style, Buffer.from(`${style}|${userId}`))
    );
    buttons.push(row);
  }
  return buttons;
}

// Function to initiate the image generation process with buttons
export async function genButtons(userId, chat, msgId, message) {
  // Store data in the globalchat variable
  globalchat[userId] = {
    chatId: chat.chatId,
    message,
    msgId,
    chat,
    initialMsgId: null, // Initialize initialMsgId here
  };

  // Create buttons with a reference to the stored userId
  const buttons = [
    [
      Button.inline("Fast Gen", Buffer.from(`select-style-flux-schnell|${userId}`)),
      Button.inline("Slow Gen", Buffer.from(`select-style-replicate-gen|${userId}`)),
    ],
    // [Button.inline("Multiple Gen", Buffer.from(`speed-gen|${userId}`))] // Will update this one after bug fixes
  ];

  // Send a message with buttons to the user
  const initialMsg = await client.sendMessage(chat, {
    message: `Please choose an image generation model: 
    <pre>PS: Slow Model are more accurate.</pre>`,
    replyTo: msgId,
    buttons: buttons,
    parseMode: "md2",
  });

  // Update initialMsgId in globalchat
  globalchat[userId].initialMsgId = initialMsg.id;
  // setvalueData(userId, initialMsg.id);
}

client.addEventHandler(ButtonHandler, new CallbackQuery({ func: (event) => {
  const callbackData = event.query.data.toString();
  return !(callbackData.startsWith('select-song') || callbackData.startsWith('next-page') || callbackData.startsWith('prev-page') || callbackData.startsWith('full_content:') || callbackData.startsWith('links_only:') || callbackData.startsWith('read_url:') || callbackData.startsWith('analyze_url:') || callbackData.startsWith('summarize_url:') || callbackData.startsWith('full_content|') || callbackData.startsWith('links_only|') || callbackData.startsWith('analyze_url|'));
}}));

// Callback handler for button clicks
async function ButtonHandler(event) {
  // Get the userId from the event (user who clicked the button)
  const clickedUserId = event.query.userId;
if(!clickedUserId) return
  const callbackData = event.query.data.toString("utf-8").trim(); // Get the callback data
  const callbackQueryId = event.query.queryId;
  // Access chat and msgId from globalchat
  const chat = globalchat[clickedUserId]?.chat || event.query?.peer?.userId;
  const msgId = globalchat[clickedUserId]?.msgId;

  // Split the callback data to get the action and original userId
  const [action, originalUserId] = callbackData.split("|");
if(!originalUserId && action) return

  // Ensure that only the user who initiated the process can click the button
  if (clickedUserId.toString() !== originalUserId.toString()) {
    // Send a message back to the chat if the user is not the one who initiated
    await client.invoke(
      new Api.messages.SetBotCallbackAnswer({
        queryId: callbackQueryId, // Use the query ID from event
        message: "Your are not the one who initiated this message",
        alert: true, // Show as an alert popup
      })
    );

    return; // Return early if the clicked user is different
  }

  // console.log("Callback data received:", action);

  // Retrieve the message using the originalUserId from globalchat
  const message = globalchat[originalUserId]?.message;
  // console.log("Message retrieved:", message);

  switch (action) {
    // Handle style selection
    default:
      if (predefinedStyles.includes(action)) {
        const selectedModel = globalchat[originalUserId]?.selectedModel;
        const selectedStyle = action;

        if (!selectedModel) {
          await client.sendMessage(chat, {
            message: "Please select a model first.",
            replyTo: msgId,
          });
          return;
        }

        // Update message to show generation in progress
        client.editMessage(chat, {
          message: parseInt(globalchat[originalUserId]?.initialMsgId),
          text: `Generating image in ${selectedStyle} style, please wait...`,
          parseMode: "md2",
        });

        // Call the appropriate generation function based on selected model
        if (selectedModel === "flux-schnell") {
          await generateImage4(
            originalUserId,
            chat,
            msgId,
            message.replace(/\/gen/, ""),
            parseInt(globalchat[originalUserId]?.initialMsgId),
            selectedStyle
          );
        } else if (selectedModel === "replicate-gen") {
          await genImage4(
            originalUserId,
            chat,
            msgId,
            message.replace(/\/gen/, ""),
            parseInt(globalchat[originalUserId]?.initialMsgId),
            selectedStyle
          );
        }
        break;
      }
      // Fall through to other cases

    case "select-style-flux-schnell":
      // Store selected model and show style selection
      globalchat[originalUserId].selectedModel = "flux-schnell";
      const fluxStyleButtons = createStyleButtons(originalUserId);
      client.editMessage(chat, {
        message: parseInt(globalchat[originalUserId]?.initialMsgId),
        text: `Please select a style for your image:`,
        buttons: fluxStyleButtons,
        parseMode: "md2",
      });
      break;

    case "select-style-replicate-gen":
      // Store selected model and show style selection
      globalchat[originalUserId].selectedModel = "replicate-gen";
      const replicateStyleButtons = createStyleButtons(originalUserId);
      client.editMessage(chat, {
        message: parseInt(globalchat[originalUserId]?.initialMsgId),
        text: `Please select a style for your image:`,
        buttons: replicateStyleButtons,
        parseMode: "md2",
      });
      break;

    case "speed-gen":
      // console.log("speed-gen button clicked");

      // client.editMessage(chat, {
      //   message: parseInt(globalchat[originalUserId]?.initialMsgId),
      //   text: `Replying you with an image , please wait ...`,
      //   parseMode: "md2",
      // });

      const speedGenMessage = await client.editMessage(chat, {
        text: "How many would you like to generate?",
        message: globalchat[originalUserId]?.initialMsgId,
        buttons: [
          [
            Button.inline("1", Buffer.from(`speed-1|${originalUserId}`)),
            Button.inline("2", Buffer.from(`speed-2|${originalUserId}`)),
          ],
          [
            Button.inline("3", Buffer.from(`speed-3|${originalUserId}`)),
            Button.inline("4", Buffer.from(`speed-4|${originalUserId}`)),
          ],
        ],
        parseMode: "md2",
      });

      globalchat[originalUserId].speedGenMessageId = speedGenMessage.id;
      // await genImage2(
      //   originalUserId,
      //   chat,
      //   msgId,
      //   message.replace(/\/gen/, ""),
      //   parseInt(globalchat[originalUserId]?.initialMsgId)
      // );
      break;
    case "speed-1":
      // console.log("speed-1 button clicked");
      // console.log(globalchat[originalUserId]?.initialMsgId)
      client.editMessage(chat, {
        message: parseInt(globalchat[originalUserId]?.initialMsgId),
        text: `Replying you with an image , please wait ...`,
        parseMode: "md2",
      });
      await genImage2(
        originalUserId,
        chat,
        msgId,
        message.replace(/\/gen/, ""),
        1,
        parseInt(globalchat[originalUserId]?.initialMsgId)
      );
      break;
    case "speed-2":
      // console.log("speed-2 button clicked");
      client.editMessage(chat, {
        message: parseInt(globalchat[originalUserId]?.initialMsgId),
        text: `Replying you with 2 images , please wait ...`,
        parseMode: "md2",
      });
      await genImage2(
        originalUserId,
        chat,
        msgId,
        message.replace(/\/gen/, ""),
        2,
        parseInt(globalchat[originalUserId]?.initialMsgId)
      );
      break;
    case "speed-3":
      // console.log("speed-3 button clicked");
      client.editMessage(chat, {
        message: parseInt(globalchat[originalUserId]?.initialMsgId),
        text: `Replying you with 3 images , please wait ...`,
        parseMode: "md2",
      });
      await genImage2(
        originalUserId,
        chat,
        msgId,
        message.replace(/\/gen/, ""),
        3,
        parseInt(globalchat[originalUserId]?.initialMsgId)
      );
      break;
    case "speed-4":
      // console.log("speed-4 button clicked");
      client.editMessage(chat, {
        message: parseInt(globalchat[originalUserId]?.initialMsgId),
        text: `Replying you with 4 images , please wait ...`,
        parseMode: "md2",
      });
      await genImage2(
        originalUserId,
        chat,
        msgId,
        message.replace(/\/gen/, ""),
        4,
        parseInt(globalchat[originalUserId]?.initialMsgId)
      );
      break;
    case "replicate-gen":
      // console.log("replicate-gen button clicked");
      client.editMessage(chat, {
        message: parseInt(globalchat[originalUserId]?.initialMsgId),
        text: `Replying you with an image , please wait ...`,
        parseMode: "md2",
      });
      await genImage4(
        originalUserId,
        chat,
        msgId,
        message.replace(/\/gen/, ""),
        parseInt(globalchat[originalUserId]?.initialMsgId)
      );
      break;

    // default:
    //   // console.log("Unknown callback data:", callbackData);
    //   await client.sendMessage(chat, {
    //     message: "Unknown button clicked. Please try again.",
    //     replyTo: msgId,
    //   });
    //   break;
  }
}
