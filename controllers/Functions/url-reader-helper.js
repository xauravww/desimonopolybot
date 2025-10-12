import { readUrlContent } from './url-reader.js';
import { invokeCustomOpenAI } from './gemini/openai-compatible.js';

/**
 * URL Reader Helper Function
 * Provides a unified interface for reading and analyzing URLs in the search functionality
 * @param {string} url - The URL to read and analyze
 * @param {object} options - Options for reading and analysis
 * @param {number} options.timeoutMs - Timeout in milliseconds (default: 15000)
 * @param {number} options.maxLength - Maximum content length to read (default: 8000)
 * @param {boolean} options.analyze - Whether to perform AI analysis (default: true)
 * @param {string} options.analysisPrompt - Custom analysis prompt (optional)
 * @returns {Promise<{content: string, analysis?: string, error?: string}>}
 */
export async function readUrlForSearch(url, options = {}) {
  const {
    timeoutMs = 15000,
    maxLength = 8000,
    analyze = true,
    analysisPrompt
  } = options;

  try {
    // Read URL content
    const content = await readUrlContent(url, timeoutMs, {
      maxLength: maxLength
    });

    if (!content || content.trim().length === 0) {
      return {
        content: '',
        error: 'Unable to read page content'
      };
    }

    let analysis = null;

    // Perform AI analysis if requested
    if (analyze) {
      const defaultPrompt = `Please analyze this webpage and provide a structured summary including:

1. **Page Title/Topic**: What is the main subject of this page?
2. **Key Content**: Main information and important points (keep concise)
3. **Page Structure**: Main sections/headings if visible
4. **Navigation/Links**: Important links or navigation elements found on the page
5. **Purpose**: What appears to be the purpose of this page?

URL: ${url}

Content:
${content}

Provide a clean, well-formatted analysis:`;

      const prompt = analysisPrompt || defaultPrompt;

      // Directly call the OpenAI proxy for analysis (no Telegram integration needed)
      const analysisResponse = await invokeCustomOpenAI(prompt, undefined, null); // null senderId for background analysis
      console.log("analysisResponse openai:", analysisResponse)
      let analysisText = "";
      if (analysisResponse?.choices?.[0]?.message?.content) {
        analysisText = analysisResponse.choices[0].message.content;
        console.log("analysisText extracted:", analysisText.substring(0, 100) + "...");
      } else if (typeof analysisResponse === 'string') {
        analysisText = analysisResponse;
      } else {
        console.log("analysisResponse is undefined or invalid:", analysisResponse);
        analysisText = "Unable to generate page analysis.";
      }

      analysis = analysisText;
    }

    return {
      content,
      analysis,
      error: null
    };

  } catch (error) {
    console.error("Error in readUrlForSearch:", error);

    let errorMessage = "An error occurred while reading the page.";

    if (error.message.includes('timeout')) {
      errorMessage = "Page load timed out. The website may be slow or unresponsive.";
    } else if (error.message.includes('Invalid URL')) {
      errorMessage = "Invalid URL format.";
    } else if (error.message.includes('HTTP')) {
      errorMessage = "Unable to access the webpage. It may be down or blocking requests.";
    }

    return {
      content: '',
      analysis: null,
      error: errorMessage
    };
  }
}

/**
 * Enhanced URL analysis with multiple options
 * @param {string} url - The URL to analyze
 * @param {object} options - Analysis options
 * @returns {Promise<{summary: string, fullContent?: string, links?: string[], error?: string}>}
 */
export async function analyzeUrlForSearch(url, options = {}) {
  const result = await readUrlForSearch(url, options);

  if (result.error) {
    return {
      summary: '',
      error: result.error
    };
  }

  // Extract links from content (basic regex approach)
  const linkRegex = /https?:\/\/[^\s<>"']+/gi;
  const links = result.content.match(linkRegex) || [];

  return {
    summary: result.analysis || 'Content read successfully',
    fullContent: result.content,
    links: links.slice(0, 10), // Limit to first 10 links
    error: null
  };
}