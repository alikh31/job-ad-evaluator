const ongoingEvaluations = new Map(); // URL -> { tabIds: Set, startTime }

const CACHE_KEY_PREFIX = 'eval_cache_';

async function getCachedEvaluation(url) {
  const key = CACHE_KEY_PREFIX + url;
  const result = await chrome.storage.local.get(key);
  return result[key] || null;
}

async function setCachedEvaluation(url, data) {
  const key = CACHE_KEY_PREFIX + url;
  await chrome.storage.local.set({ [key]: data });
}

async function clearCachedEvaluation(url) {
  const key = CACHE_KEY_PREFIX + url;
  await chrome.storage.local.remove(key);
}

async function clearAllCache() {
  const allData = await chrome.storage.local.get(null);
  const cacheKeys = Object.keys(allData).filter(key => key.startsWith(CACHE_KEY_PREFIX));
  await chrome.storage.local.remove(cacheKeys);
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'evaluate') {
    handleEvaluation(request.jobDescription, request.tabId, request.url)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ error: error.message }));
    return true; // Keep the message channel open for async response
  }

  if (request.action === 'getStatus') {
    (async () => {
      const normalizedUrl = normalizeURL(request.url);

      // Check if evaluation is in progress for this URL
      if (normalizedUrl && ongoingEvaluations.has(normalizedUrl)) {
        sendResponse({ status: 'in_progress', data: ongoingEvaluations.get(normalizedUrl) });
        return;
      }

      // Check persistent cache
      if (normalizedUrl) {
        const cached = await getCachedEvaluation(normalizedUrl);
        if (cached) {
          sendResponse({ status: 'completed', data: cached });
          return;
        }
      }

      sendResponse({ status: 'none' });
    })();
    return true;
  }

  if (request.action === 'clearCache') {
    (async () => {
      if (request.url) {
        const normalizedUrl = normalizeURL(request.url);
        await clearCachedEvaluation(normalizedUrl);
        ongoingEvaluations.delete(normalizedUrl);
      } else {
        await clearAllCache();
        ongoingEvaluations.clear();
      }
      sendResponse({ success: true });
    })();
    return true;
  }
});

// Normalize URL by removing hash and certain query parameters
function normalizeURL(url) {
  if (!url) return null;

  try {
    const urlObj = new URL(url);
    // Remove hash
    urlObj.hash = '';
    // Remove common tracking parameters
    const paramsToRemove = ['utm_source', 'utm_medium', 'utm_campaign', 'ref', 'source'];
    paramsToRemove.forEach(param => urlObj.searchParams.delete(param));
    return urlObj.toString();
  } catch (e) {
    return url;
  }
}

// Auto-evaluate job pages when they finish loading
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // Only trigger when page is completely loaded
  if (changeInfo.status !== 'complete') return;

  // Check if auto-evaluation is enabled
  const settings = await chrome.storage.sync.get(['autoEvaluate']);
  if (settings.autoEvaluate === false) return; // Default is true (enabled)

  // Check if URL matches job-related patterns
  if (!isJobRelatedURL(tab.url)) return;

  const normalizedUrl = normalizeURL(tab.url);
  if (!normalizedUrl) return;

  // Don't auto-evaluate if already in progress
  if (ongoingEvaluations.has(normalizedUrl)) return;

  // Don't auto-evaluate if already cached (persistent storage check)
  const cached = await getCachedEvaluation(normalizedUrl);
  if (cached) return;

  // Check if settings are configured
  const config = await chrome.storage.sync.get(['resumePath', 'resumeContent', 'apiEndpoint', 'apiModel', 'apiToken']);
  const hasResume = (config.resumePath && config.resumePath.trim()) || (config.resumeContent && config.resumeContent.trim());
  const hasApiSettings = config.apiEndpoint && config.apiModel && config.apiToken;

  if (!hasResume || !hasApiSettings) return;

  // Try to extract and evaluate
  try {
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tabId },
      func: () => {
        // Inline extraction function
        const selectors = [
          '[class*="job-description"]',
          '[class*="jobdescription"]',
          '[id*="job-description"]',
          '[id*="jobdescription"]',
          '[class*="description"]',
          'article',
          'main',
          '[role="main"]'
        ];

        for (const selector of selectors) {
          const element = document.querySelector(selector);
          if (element) {
            const text = element.innerText || element.textContent;
            if (text && text.trim().length > 100) {
              return text.trim();
            }
          }
        }

        const text = document.body.innerText || document.body.textContent;
        return text.trim();
      }
    });

    const jobDescription = result.result;
    if (jobDescription && jobDescription.trim().length > 100) {
      // Start evaluation in background
      handleEvaluation(jobDescription, tabId, normalizedUrl).catch(err => {
        console.error('Auto-evaluation failed:', err);
      });
    }
  } catch (error) {
    console.error('Failed to auto-evaluate:', error);
  }
});

// Check if URL is job-related
function isJobRelatedURL(url) {
  if (!url) return false;

  const jobKeywords = [
    'job', 'jobs', 'career', 'careers', 'position', 'positions',
    'employment', 'opportunity', 'opportunities', 'vacancy', 'vacancies',
    'hiring', 'recruit', 'recruiting', 'apply', 'application'
  ];

  const urlLower = url.toLowerCase();

  // Check if any job keyword is in the URL
  return jobKeywords.some(keyword => urlLower.includes(keyword));
}

async function handleEvaluation(jobDescription, tabId, url) {
  try {
    const normalizedUrl = normalizeURL(url);

    // Check if we already have a cached result for this URL (persistent storage)
    if (normalizedUrl) {
      const cached = await getCachedEvaluation(normalizedUrl);
      if (cached) {
        return cached;
      }
    }

    // Check if an evaluation is already in progress for this URL
    if (normalizedUrl && ongoingEvaluations.has(normalizedUrl)) {
      // Add this tab to the list of tabs waiting for this evaluation
      const ongoing = ongoingEvaluations.get(normalizedUrl);
      ongoing.tabIds.add(tabId);
      return {
        status: 'in_progress',
        message: 'Evaluation already in progress. Please wait...'
      };
    }

    // Mark evaluation as in progress for this URL
    if (normalizedUrl) {
      ongoingEvaluations.set(normalizedUrl, {
        url: normalizedUrl,
        tabIds: new Set([tabId]),
        startTime: Date.now()
      });
    }

    // Get settings from storage
    const settings = await chrome.storage.sync.get(['resumePath', 'resumeContent', 'apiEndpoint', 'apiModel', 'apiToken']);

    // User needs either resumePath OR resumeContent, plus all API settings
    const hasResume = (settings.resumePath && settings.resumePath.trim()) || (settings.resumeContent && settings.resumeContent.trim());
    const hasApiSettings = settings.apiEndpoint && settings.apiModel && settings.apiToken;

    if (!hasResume || !hasApiSettings) {
      if (normalizedUrl) ongoingEvaluations.delete(normalizedUrl);
      throw new Error('Please configure all settings first');
    }

    // Fetch resume content (fetchResume will check resumeContent first, then resumePath)
    const resumeContent = await fetchResume(settings.resumePath);

    // Call LLM API
    const evaluation = await callLLMAPI(
      settings.apiEndpoint,
      settings.apiModel,
      settings.apiToken,
      resumeContent,
      jobDescription
    );

    // Cache the result for this URL (persistent storage)
    const evaluationWithMeta = {
      ...evaluation,
      timestamp: Date.now(),
      url: normalizedUrl
    };

    if (normalizedUrl) {
      await setCachedEvaluation(normalizedUrl, evaluationWithMeta);
      ongoingEvaluations.delete(normalizedUrl);
    }

    return evaluationWithMeta;
  } catch (error) {
    console.error('Evaluation error:', error);
    const normalizedUrl = normalizeURL(url);
    if (normalizedUrl) ongoingEvaluations.delete(normalizedUrl);
    throw error;
  }
}

async function fetchResume(resumePath) {
  try {
    // Get resume content from storage (pasted content takes precedence)
    const settings = await chrome.storage.sync.get(['resumeContent']);
    if (settings.resumeContent && settings.resumeContent.trim()) {
      return settings.resumeContent;
    }

    // Check if resumePath is provided and is a URL
    if (resumePath && resumePath.trim()) {
      if (resumePath.startsWith('http://') || resumePath.startsWith('https://')) {
        const response = await fetch(resumePath);
        if (!response.ok) {
          throw new Error(`Failed to fetch resume: ${response.statusText}`);
        }
        return await response.text();
      } else {
        // It's a local path
        throw new Error('For local files, please paste your resume content in the settings page');
      }
    }

    // Neither resumeContent nor resumePath is provided
    throw new Error('Please provide either resume content or resume URL in settings');
  } catch (error) {
    throw new Error(`Failed to load resume: ${error.message}`);
  }
}

// Helper function to determine which token parameter to use based on model
function getTokenParameter(model) {
  // GPT-4o and newer models use max_completion_tokens
  // Older models use max_tokens
  const newModels = ['gpt-4o', 'gpt-4.5', 'gpt-5', 'o1', 'o3'];

  // Check if model name starts with any of the new model prefixes
  const isNewModel = newModels.some(prefix => model.toLowerCase().startsWith(prefix));

  return isNewModel ? 'max_completion_tokens' : 'max_tokens';
}

// Helper function to check if model supports temperature parameter
function supportsTemperature(model) {
  // o1, o3, and gpt-5 series models don't support custom temperature
  const noTemperatureModels = ['o1', 'o3', 'gpt-5'];

  // Check if model name starts with any of the restricted model prefixes
  const isRestricted = noTemperatureModels.some(prefix => model.toLowerCase().startsWith(prefix));

  return !isRestricted;
}

async function callLLMAPI(endpoint, model, token, resumeContent, jobDescription) {
  const prompt = `You are a job application expert. Analyze the following job description against the candidate's resume.

Resume:
${resumeContent}

Job Description:
${jobDescription}

Please respond in the following JSON format:
{
  "score": <number 0-100>,
  "indicators": {
    "location": {
      "status": "green|yellow|red",
      "label": "Location: <location name>",
      "reason": "<brief explanation>"
    },
    "visa": {
      "status": "green|yellow|red",
      "label": "Visa: <status>",
      "reason": "<brief explanation>"
    },
    "qualification": {
      "status": "green|yellow|red",
      "label": "Qualification",
      "reason": "<brief explanation>"
    },
    "experience": {
      "status": "green|yellow|red",
      "label": "Experience",
      "reason": "<brief explanation>"
    },
    "skills": {
      "status": "green|yellow|red",
      "label": "Skills Match",
      "reason": "<brief explanation>"
    },
    "salary": {
      "status": "green|yellow|red",
      "label": "Salary Range",
      "reason": "<brief explanation>"
    }
  },
  "gaps": "<Summarize the key gaps between the candidate and job requirements in 200 words or less. Be concise and specific. What's missing or mismatched?>",
  "suggestedSummary": "<A modified professional summary tailored to this job. Keep it similar length to the original resume summary (typically 3-5 sentences). Make it compelling and highlight relevant experience for THIS specific role.>",
  "analysis": "<Concise analysis in less than 400 words. Be direct and to the point. Focus on key strengths and overall fit. Do NOT repeat the gaps here.>",
  "suggestions": "<Specific, actionable resume improvements beyond the summary. Bullet points preferred.>"
}

Status Guidelines:
- green: Perfect match, no issues
- yellow: Acceptable with minor concerns, may need relocation or adjustment
- red: Major mismatch, needs visa sponsorship, or not possible

Be honest and realistic in your assessment.`;

  try {
    // Determine which token parameter to use
    const tokenParam = getTokenParameter(model);

    // Build request body
    const requestBody = {
      model: model,
      messages: [
        {
          role: 'user',
          content: prompt
        }
      ]
    };

    // Add temperature only if the model supports it
    if (supportsTemperature(model)) {
      requestBody.temperature = 0.7;
    }

    // Add the appropriate token parameter
    requestBody[tokenParam] = 100000;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`API request failed: ${response.status} ${response.statusText} - ${errorText}`);
    }

    const data = await response.json();

    // Extract the response content (OpenAI format)
    let content = data.choices[0].message.content;

    // Try to parse JSON from the response
    try {
      // Remove markdown code blocks if present
      content = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(content);
      return {
        score: parsed.score,
        indicators: parsed.indicators || {},
        gaps: parsed.gaps || '',
        suggestedSummary: parsed.suggestedSummary || '',
        analysis: parsed.analysis,
        suggestions: parsed.suggestions
      };
    } catch (parseError) {
      // If JSON parsing fails, extract information manually
      console.warn('Failed to parse LLM response as JSON:', parseError);
      return {
        score: extractScore(content),
        indicators: {},
        gaps: '',
        suggestedSummary: '',
        analysis: content,
        suggestions: 'Please review the full analysis above for improvement suggestions.'
      };
    }
  } catch (error) {
    throw new Error(`LLM API call failed: ${error.message}`);
  }
}

function extractScore(text) {
  // Try to extract a score from the text
  const scoreMatch = text.match(/score[:\s]+(\d+)/i);
  if (scoreMatch) {
    return scoreMatch[1];
  }
  return 'N/A';
}
