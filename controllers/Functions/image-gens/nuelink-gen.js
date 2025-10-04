import { client } from "../../../client-init.js";
import axios from "axios";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Function to generate images using Nuelink API
export async function generateImageNuelink(prompt, style = null) {
    try {
        // Append style to prompt, default to "Cartoon" if not provided
        const finalStyle = style || "Cartoon";
        const fullPrompt = `${prompt}, ${finalStyle}`;

        const apiData = {
            action: "TTI",
            prompt: fullPrompt
        };

        const response = await axios.post("https://tools.nuelink.com/api/ai/assist", apiData, {
            headers: {
                'Content-Type': 'application/json',
                // No X-Api-Key header as per instructions
            }
        });

        return { success: true, url: `data:image/png;base64,${Buffer.from(response.data).toString('base64')}` };
    } catch (error) {
        console.error("Error generating image with Nuelink:", error.message);
        throw error;
    }
}