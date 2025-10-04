import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { client } from '../client-init.js';
import { invokeCustomOpenAI } from '../controllers/Functions/gemini/openai-compatible.js';
import { genImage4 as replicateGen } from '../controllers/Functions/image-gens/replicate-gen.js';
import { generateImageNuelink } from '../controllers/Functions/image-gens/nuelink-gen.js';
import youtubesearchapi from 'youtube-search-api';
import pkg from 'denethdev-ytmp3';
const { ddownr } = pkg;
import { Api } from 'telegram';
import { searchQuery } from '../controllers/Functions/search.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tempDir = path.join(process.cwd(), 'temp_agent_files');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Tool definitions (OpenAI-style schemas)
export const tools = [
  {
    type: 'function',
    function: {
      name: 'image_gen',
      description: 'Generate an AI image based on a text prompt using the Nuelink API.',
      parameters: {
        type: 'object',
        properties: {
          prompt: {
            type: 'string',
            description: 'The text prompt describing the image to generate.'
          },
          model: {
            type: 'string',
            enum: ['nuelink'],
            description: 'Model to use: "nuelink" for Nuelink API (default).'
          }
        },
        required: ['prompt']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'download_song',
      description: 'Download a song by name from YouTube as MP3.',
      parameters: {
        type: 'object',
        properties: {
          songName: {
            type: 'string',
            description: 'The name of the song to download (e.g., "song title by artist").'
          }
        },
        required: ['songName']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_random_gif',
      description: 'Retrieve a random GIF from a predefined channel.',
      parameters: {
        type: 'object',
        properties: {}
      },
      required: []
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_lyrics',
      description: 'Search for song lyrics by title and artist.',
      parameters: {
        type: 'object',
        properties: {
          song: {
            type: 'string',
            description: 'The song title.'
          },
          artist: {
            type: 'string',
            description: 'The artist name (optional).'
          }
        },
        required: ['song']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_user_id',
      description: 'Get the Telegram user ID of the current user.',
      parameters: {
        type: 'object',
        properties: {}
      },
      required: []
    }
  },
  {
    type: 'function',
    function: {
      name: 'analyze_image',
      description: 'Analyze an image using AI vision to describe its content.',
      parameters: {
        type: 'object',
        properties: {
          imageBase64: {
            type: 'string',
            description: 'The base64-encoded image data (data URI format).'
          },
          prompt: {
            type: 'string',
            description: 'Optional prompt for analysis (default: "Describe this image").'
          }
        },
        required: ['imageBase64']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Perform a web search using DuckDuckGo and return relevant results.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The search query.'
          }
        },
        required: ['query']
      }
    }
  }
];

// Wrapper functions
export async function imageGenTool({ prompt, model = 'nuelink' }) {
  try {
    const imageBuffer = await generateImageNuelink(prompt);
    const tempImagePath = path.join(tempDir, `${Date.now()}_image.png`);
    fs.writeFileSync(tempImagePath, imageBuffer);
    return { success: true, result: { description: `Generated image for prompt: ${prompt}`, filePath: tempImagePath } };
  } catch (error) {
    console.error('imageGenTool error:', error);
    return { success: false, result: 'Failed to generate image: ' + error.message };
  }
}

export async function downloadSongTool({ songName }) {
  try {
    // Non-interactive: search top result
    const data = await youtubesearchapi.GetListByKeyword(songName, false, 1, { type: "video" });
    if (!data?.items?.length) {
      return { success: false, result: 'No song found for ' + songName };
    }

    const selectedSong = data.items[0];
    const songUrl = `https://www.youtube.com/watch?v=${selectedSong.videoId}`;
    const response = await ddownr.download(songUrl, 'mp3');
    if (!response?.downloadUrl) {
      return { success: false, result: 'Failed to get download URL' };
    }

    const rawTitle = response.title || songName;
    const sanitizedTitle = rawTitle.replace(/[\/\\:*?"<>|]/g, "_").slice(0, 100);
    const filePath = path.join(tempDir, `${sanitizedTitle}.mp3`);

    const downloadedFile = await downloadFile(response.downloadUrl, filePath); // Define downloadFile helper below
    return { success: true, result: { description: `Downloaded song: ${rawTitle}`, filePath: downloadedFile } };
  } catch (error) {
    console.error('downloadSongTool error:', error);
    return { success: false, result: 'Failed to download song: ' + error.message };
  }
}

export async function getRandomGifTool() {
  try {
    const randomNumber = Math.floor(Math.random() * 1000);
    const gifUrl = `https://t.me/${process.env.GIFS_CHANNEL_USERNAME}/${randomNumber}`;
    return { success: true, result: { description: 'Random GIF', url: gifUrl } };
  } catch (error) {
    console.error('getRandomGifTool error:', error);
    return { success: false, result: 'Failed to get GIF' };
  }
}

export async function searchLyricsTool({ song, artist }) {
  try {
    const query = artist ? `${song} by ${artist}` : song;
    const url = `https://api.lyrics.ovh/v1/${encodeURIComponent(artist || 'unknown')}/${encodeURIComponent(song)}`;
    const response = await axios.get(url);
    const lyrics = response.data.lyrics || 'Lyrics not found';
    return { success: true, result: { song, artist, lyrics } };
  } catch (error) {
    console.error('searchLyricsTool error:', error);
    return { success: false, result: 'Failed to search lyrics: ' + error.message };
  }
}

export async function getUserIdTool({ userId }) { // userId passed from context
  return { success: true, result: { userId: userId.toString() } };
}

export async function analyzeImageTool({ imageBase64, prompt = 'Describe this image' }) {
  console.log('analyzeImageTool called with imageBase64:', !!imageBase64, 'prompt:', prompt);
  try {
    const responseData = await invokeCustomOpenAI(prompt, imageBase64, 'agent_tool', 'You are an image analyst.');
    const analysis = responseData.choices[0]?.message?.content || 'Unable to analyze image.';
    console.log('analyzeImageTool result:', analysis.substring(0, 100) + '...');
    return { success: true, result: { description: analysis } };
  } catch (error) {
    console.error('analyzeImageTool error:', error);
    return { success: false, result: 'Failed to analyze image: ' + error.message };
  }
}

export async function webSearchTool({ query }) {
  try {
    console.log(`[SEARCH_DEBUG] Search query: ${query}`);
    console.log(`[SEARCH_DEBUG] Search engine used: SearXNG`);

    // Use SearXNG instance as in searchQuery
    const instanceUrl = process.env.SEARXNG_URL || 'http://localhost:10000';
    const response = await axios.get(`${instanceUrl}/search`, {
      params: {
        q: query,
        format: 'json',
        pageno: 1,
        limit: 5,
        safesearch: 1,
        language: 'en'
      },
      timeout: 300000
    });

    const data = response.data;

    if (!data.results || data.results.length === 0) {
      console.log(`Fetched 0 results`);
      return { success: true, result: { query, summary: 'No search results found for your query.', url: [] } };
    }

    console.log(`Fetched ${data.results.length} results`);

    // Concatenate summaries from up to 5 results
    const summaries = data.results.map(result => result.content || result.title || '').join(' ');
    const urls = data.results.map(result => result.url || '');

    console.log(`[SEARCH_DEBUG] Final result: "${summaries.substring(0, 100)}..."`);

    return { success: true, result: { query, summary: summaries, url: urls } };
  } catch (error) {
    console.error('webSearchTool error:', error);
    return { success: false, result: 'Failed to search web: ' + error.message };
  }
}

// Helper for download
async function downloadFile(url, filePath) {
  const response = await axios({ method: "get", url, responseType: "stream" });
  const writer = fs.createWriteStream(filePath);
  response.data.pipe(writer);
  return new Promise((resolve, reject) => {
    writer.on("finish", () => resolve(filePath));
    writer.on("error", reject);
  });
}

// Note: Add import sharp from 'sharp'; at top if not already (package.json has sharp)
import sharp from 'sharp';