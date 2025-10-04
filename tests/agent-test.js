import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { enhancedClassifyAI } from '../controllers/Functions/classify-ai.js';
import * as agentTools from '../tools/agent-tools.js';
import * as openaiCompat from '../controllers/Functions/gemini/openai-compatible.js';
import * as globalContext from '../controllers/utils/global-context.js';
import * as clientInit from '../client-init.js';
import * as queryGemini from '../controllers/Functions/gemini/query_gemini-api.js';
import axios from 'axios';

// Setup
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const tempDir = path.join(__dirname, 'temp_test_files');
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Env mocks
process.env.AI_PERSONALITY = 'friendly';
process.env.REPLICATE_API_TOKEN = 'mock_token';
process.env.GEMINI_API_KEY = 'mock_key';
process.env.SYSTEM_INSTRUCTIONS_GEMINI = 'You are a friendly AI assistant.';

// Mock client - override export
const mockClient = {
  downloadMedia: async (msg) => Buffer.from('mock image data'),
  getInputEntity: async () => ({ inputPeer: 'mock' }),
  connect: async () => {},
  is_connected: true
};
delete clientInit.client;
Object.defineProperty(clientInit, 'client', {
  value: mockClient,
  writable: true,
  configurable: true
});

// Manual mock axios
const mockAxiosPost = (url, data, config) => {
  if (url.includes('replicate')) {
    return Promise.resolve({ data: { data: [{ url: 'https://mock.image.url' }] } });
  }
  if (url.includes('duckduckgo')) {
    return Promise.resolve({ data: { Abstract: 'Mock search result' } });
  }
  if (url.includes('lyrics.ovh')) {
    return Promise.resolve({ data: { lyrics: 'Mock lyrics' } });
  }
  if (url.includes('generativelanguage')) {
    return Promise.resolve({ data: { candidates: [{ content: { parts: [{ text: 'Gemini fallback response' }] } }] } });
  }
  return Promise.reject(new Error('Mock post error'));
};

const mockAxiosGet = (url, config) => {
  if (url === 'https://mock.image.url') {
    return Promise.resolve({ data: Buffer.from('mock image buffer') });
  }
  if (url.includes('download')) {
    const filePath = path.join(tempDir, 'mock_song.mp3');
    fs.writeFileSync(filePath, 'mock song data');
    return Promise.resolve({ data: fs.createReadStream(filePath) });
  }
  return Promise.reject(new Error('Mock get error'));
};

axios.post = mockAxiosPost;
axios.get = mockAxiosGet;

// Mock global-context
globalContext.getGlobalValue = () => ({});
globalContext.setGlobalValue = () => {};
globalContext.getUserSpecificValue = () => 'male';

// Mock invokeCustomOpenAI
let mockResponses = [];
let responseIndex = 0;
const originalInvoke = openaiCompat.invokeCustomOpenAI;
openaiCompat.invokeCustomOpenAI = async (...args) => {
  const resp = mockResponses[responseIndex++];
  if (resp.error) {
    throw new Error('Mock OpenAI failure');
  }
  return resp;
};

// Mock Gemini for fallback
queryGemini.gemini = async (prompt, userId, system) => ({
  responseText: `Gemini fallback: Friendly response to "${prompt.substring(0, 20)}". What next?`
});

// Mock tool functions
const mockToolResults = {
  imageGenTool: async (args) => ({ success: true, result: { filePath: path.join(tempDir, 'mock_image.png'), description: 'Generated image' } }),
  downloadSongTool: async (args) => ({ success: true, result: { filePath: path.join(tempDir, 'mock_song.mp3'), description: 'Downloaded song' } }),
  searchLyricsTool: async (args) => ({ success: true, result: { lyrics: 'Mock lyrics' } }),
  analyzeImageTool: async (args) => ({ success: true, result: { description: 'Mock analysis: a cat' } }),
  webSearchTool: async (args) => ({ success: true, result: { summary: 'Mock search' } }),
  getRandomGifTool: async (args) => ({ success: true, result: { url: 'mock.gif' } })
};

Object.entries(mockToolResults).forEach(([name, fn]) => {
  agentTools[name] = fn;
});

// Test cases
const testCases = [
  {
    name: '1. Text query triggering image_gen',
    text: 'Generate a cat image',
    message: null,
    userId: 123,
    chat: 'mock',
    imageBase64: null,
    responses: [
      { tool_calls: [{ name: 'image_gen', args: { prompt: 'a cat' } }] },
      { content: "Here's your fluffy cat! 🐱 What do you think?" }
    ],
    expectMedia: true,
    expectText: /fluffy cat.*What do you think\?/i
  },
  {
    name: '2. Song download',
    text: 'Download song Bohemian Rhapsody',
    message: null,
    userId: 123,
    chat: 'mock',
    imageBase64: null,
    responses: [
      { tool_calls: [{ name: 'download_song', args: { songName: 'Bohemian Rhapsody' } }] },
      { content: "Downloaded your song! 🎵 Enjoy! What next?" }
    ],
    expectMedia: true,
    expectText: /song.*What next\?/i
  },
  {
    name: '3. Vision analysis',
    text: 'Describe this image',
    message: { media: { photo: true } },
    userId: 123,
    chat: 'mock',
    imageBase64: null,
    responses: [
      { content: "This image shows a cat. Cute! 🐱 What do you think?" }
    ],
    expectMedia: false,
    expectText: /cat.*What do you think\?/i
  },
  {
    name: '4. Multi-tool chain (search lyrics then comment)',
    text: 'Search lyrics for Bohemian Rhapsody and comment',
    message: null,
    userId: 123,
    chat: 'mock',
    imageBase64: null,
    responses: [
      { tool_calls: [{ name: 'search_lyrics', args: { song: 'Bohemian Rhapsody' } }] },
      { content: "Lyrics found. Epic song! What do you think?" }
    ],
    expectMedia: false,
    expectText: /Lyrics.*Epic.*What do you think\?/i
  },
  {
    name: '5. Error case (invalid tool)',
    text: 'Use invalid tool',
    message: null,
    userId: 123,
    chat: 'mock',
    imageBase64: null,
    responses: [
      { tool_calls: [{ name: 'invalid_tool', args: {} }] },
      { content: "Unknown tool. Fallback: Sorry, that didn't work. What else?" }
    ],
    expectMedia: false,
    expectText: /Unknown tool.*What else\?/i
  },
  {
    name: '6. Gemini fallback',
    text: 'Simple query',
    message: null,
    userId: 123,
    chat: 'mock',
    imageBase64: null,
    responses: [
      { error: true }
    ],
    expectMedia: false,
    expectText: /Gemini fallback.*Simple query.*What next\?/i
  }
];

// Run tests
async function runTests() {
  console.log('=== AI Agent Simulation Tests ===');
  let passes = 0;
  const total = testCases.length;

  for (const tc of testCases) {
    try {
      // Reset mocks
      responseIndex = 0;
      mockResponses = tc.responses;
      mockClient.downloadMedia = async () => Buffer.from('mock_image_data');

      // Call the function
      const result = await enhancedClassifyAI(tc.text, tc.message, tc.userId, tc.chat, tc.imageBase64);

      // Assertions
      const hasMedia = result.mediaFiles && result.mediaFiles.length > 0;
      const textMatch = tc.expectText.test(result.responseText || result.content || '');
      const passed = hasMedia === tc.expectMedia && textMatch;

      console.log(`Test "${tc.name}": ${passed ? 'PASS' : 'FAIL'}`);
      console.log(`  - Response: ${result.responseText || result.content || 'No text'}`);
      console.log(`  - Media files: ${result.mediaFiles ? result.mediaFiles.length : 0}`);
      if (!passed) {
        console.log(`  - Expected media: ${tc.expectMedia}, text match: ${textMatch}`);
      }

      if (passed) passes++;
    } catch (err) {
      console.log(`Test "${tc.name}": FAIL - Error: ${err.message}`);
    }
    console.log('---');
  }

  console.log(`\nSummary: ${passes}/${total} tests passed.`);
  // Cleanup
  if (fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

runTests().catch(err => console.error('Test run error:', err));