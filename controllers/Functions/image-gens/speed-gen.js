import { client } from "../../../client-init.js";
import axios from "axios";
import { generateImageNuelink } from "./nuelink-gen.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export async function genImage2(userId, chat, msgId, message, count, initialMessageId, style = null) {
  console.table(JSON.stringify(userId, chat, msgId, message));
  // console.log("initial msg id", initialMessageId);

  try {
    // await client.sendMessage(chat, {
    //   message: "Image generation is underway. Please hold on...",
    //   replyTo: msgId,
    // });

    // console.log("Initial message sent: Image generation is underway.");

    const prompt = message.replace(/\/gen2/, "").trim();

    const tempDir = path.join(__dirname, "temp_img");
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir);
    }

    // Generate and send each image
    for (let i = 0; i < count; i++) {
      const imageBuffer = await generateImageNuelink(prompt, style);

      const tempImagePath = path.join(tempDir, `${userId}_${i}.png`);
      fs.writeFileSync(tempImagePath, imageBuffer);

      await client.sendFile(chat, {
        file: tempImagePath,
        caption: `<code>${prompt}</code>`,
        replyTo: msgId,
        parseMode: "html",
      });

      fs.unlinkSync(tempImagePath);
    }

    // await client.editMessage(chat, {
    //   message: initialMessageId,
    //   text: `Image generation complete!`,
    // });
    await client.deleteMessages(chat, [initialMessageId], {revoke:true});
    // console.log("All images sent to the chat and temporary files deleted.");
  } catch (error) {
    console.error("Error occurred while generating image:", error.message);
    await client.sendMessage(chat, {
      message: "An error occurred during image generation. Please try again.",
      replyTo: msgId,
    });
  }
}
