document.addEventListener('DOMContentLoaded', async () => {
  const evaluateBtn = document.getElementById('evaluateBtn');
  const settingsBtn = document.getElementById('settingsBtn');
  const toggleManualBtn = document.getElementById('toggleManualBtn');
  const manualInputArea = document.getElementById('manualInputArea');
  const manualJobDescription = document.getElementById('manualJobDescription');
  const evaluateManualBtn = document.getElementById('evaluateManualBtn');
  const resultsDiv = document.getElementById('results');
  const scoreDiv = document.getElementById('score');
  const indicatorsDiv = document.getElementById('indicators');
  const gapsDiv = document.getElementById('gaps');
  const suggestedSummaryDiv = document.getElementById('suggestedSummary');
  const analysisDiv = document.getElementById('analysis');
  const suggestionsDiv = document.getElementById('suggestions');

  let currentTab = null;
  let pollInterval = null;

  // Get current tab
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab;

  // Check if settings are configured
  const settings = await chrome.storage.sync.get(['resumePath', 'resumeContent', 'apiEndpoint', 'apiModel', 'apiToken']);

  // User needs either resumePath OR resumeContent, plus all API settings
  const hasResume = (settings.resumePath && settings.resumePath.trim()) || (settings.resumeContent && settings.resumeContent.trim());
  const hasApiSettings = settings.apiEndpoint && settings.apiModel && settings.apiToken;

  if (!hasResume || !hasApiSettings) {
    evaluateBtn.disabled = true;
    evaluateBtn.textContent = 'Configure Settings First';
  } else {
    // Check for existing evaluation status on load
    await checkEvaluationStatus();
  }

  settingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  // Toggle manual input area
  toggleManualBtn.addEventListener('click', () => {
    manualInputArea.classList.toggle('hidden');
    if (!manualInputArea.classList.contains('hidden')) {
      toggleManualBtn.textContent = 'Hide Manual Input';
      manualJobDescription.focus();
    } else {
      toggleManualBtn.textContent = 'Paste Job Description';
    }
  });

  // Evaluate manual job description
  evaluateManualBtn.addEventListener('click', async () => {
    const jobDescText = manualJobDescription.value.trim();

    if (!jobDescText || jobDescText.length < 50) {
      alert('Please paste a valid job description (at least 50 characters)');
      return;
    }

    try {
      // Clear any existing cache for this URL
      await chrome.runtime.sendMessage({
        action: 'clearCache',
        url: currentTab.url
      });

      // Update UI
      evaluateManualBtn.disabled = true;
      evaluateManualBtn.textContent = 'Evaluating...';
      evaluateManualBtn.classList.add('evaluating');
      resultsDiv.classList.add('hidden');

      // Start polling for results
      startPolling();

      // Send message to background script to perform evaluation
      chrome.runtime.sendMessage({
        action: 'evaluate',
        jobDescription: jobDescText,
        tabId: currentTab.id,
        url: currentTab.url
      }).then(response => {
        if (response.error) {
          throw new Error(response.error);
        }

        if (response.status === 'in_progress') {
          // Already being handled by polling
          return;
        }

        // Display results immediately if available
        displayResults(response);
      }).catch(error => {
        stopPolling();
        evaluateManualBtn.disabled = false;
        evaluateManualBtn.textContent = 'Evaluate Pasted Text';
        evaluateManualBtn.classList.remove('evaluating');
        alert(`Error: ${error.message}`);
      });

    } catch (error) {
      stopPolling();
      evaluateManualBtn.disabled = false;
      evaluateManualBtn.textContent = 'Evaluate Pasted Text';
      evaluateManualBtn.classList.remove('evaluating');
      alert(`Error: ${error.message}`);
    }
  });

  async function checkEvaluationStatus() {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'getStatus',
        tabId: currentTab.id,
        url: currentTab.url
      });

      if (response.status === 'completed') {
        // Display cached results
        displayResults(response.data);
      } else if (response.status === 'in_progress') {
        // Show loading state and start polling
        evaluateBtn.disabled = true;
        evaluateBtn.textContent = 'Evaluating...';
        evaluateBtn.classList.add('evaluating');
        startPolling();
      }
    } catch (error) {
      console.error('Error checking status:', error);
    }
  }

  function displayResults(data) {
    // Format score as X/100
    const score = data.score || 'N/A';
    scoreDiv.textContent = typeof score === 'number' || !isNaN(score) ? `${score}/100` : score;

    // Display indicators
    displayIndicators(data.indicators || {});

    // Display gaps
    gapsDiv.textContent = data.gaps || 'No gaps identified';

    // Display suggested summary
    suggestedSummaryDiv.textContent = data.suggestedSummary || 'No suggested summary available';

    // Display analysis and suggestions
    analysisDiv.textContent = data.analysis || 'No analysis available';
    suggestionsDiv.textContent = data.suggestions || 'No suggestions available';

    resultsDiv.classList.remove('hidden');
    evaluateBtn.disabled = false;
    evaluateBtn.textContent = 'Re-evaluate Job Posting';
    evaluateBtn.classList.remove('evaluating');

    // Reset manual button state
    evaluateManualBtn.disabled = false;
    evaluateManualBtn.textContent = 'Evaluate Pasted Text';
    evaluateManualBtn.classList.remove('evaluating');

    stopPolling();
  }

  function displayIndicators(indicators) {
    indicatorsDiv.innerHTML = '';

    // Define the order of indicators
    const indicatorOrder = ['location', 'visa', 'qualification', 'experience', 'skills', 'salary'];

    indicatorOrder.forEach(key => {
      const indicator = indicators[key];
      if (!indicator) return;

      const indicatorEl = document.createElement('div');
      indicatorEl.className = `indicator ${indicator.status}`;
      indicatorEl.title = indicator.reason || '';

      const dot = document.createElement('div');
      dot.className = 'indicator-dot';

      const label = document.createElement('span');
      label.textContent = indicator.label || key;

      indicatorEl.appendChild(dot);
      indicatorEl.appendChild(label);
      indicatorsDiv.appendChild(indicatorEl);
    });

    // If no indicators, show a message
    if (indicatorsDiv.children.length === 0) {
      indicatorsDiv.textContent = 'No quick assessment available';
    }
  }

  function startPolling() {
    if (pollInterval) return; // Already polling

    pollInterval = setInterval(async () => {
      try {
        const response = await chrome.runtime.sendMessage({
          action: 'getStatus',
          tabId: currentTab.id,
          url: currentTab.url
        });

        if (response.status === 'completed') {
          displayResults(response.data);
        } else if (response.status === 'none') {
          // Evaluation failed or was cancelled
          stopPolling();
          evaluateBtn.disabled = false;
          evaluateBtn.textContent = 'Evaluate Job Posting';
          evaluateBtn.classList.remove('evaluating');
        }
      } catch (error) {
        console.error('Polling error:', error);
        stopPolling();
      }
    }, 1000); // Poll every second
  }

  function stopPolling() {
    if (pollInterval) {
      clearInterval(pollInterval);
      pollInterval = null;
    }
  }

  evaluateBtn.addEventListener('click', async () => {
    try {
      // Clear any existing cache for this URL
      await chrome.runtime.sendMessage({
        action: 'clearCache',
        url: currentTab.url
      });

      // Update UI
      evaluateBtn.disabled = true;
      evaluateBtn.textContent = 'Evaluating...';
      evaluateBtn.classList.add('evaluating');
      resultsDiv.classList.add('hidden');

      // Inject and execute content script to extract job description
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: currentTab.id },
        func: extractJobDescription
      });

      const jobDescription = result.result;

      if (!jobDescription || jobDescription.trim().length === 0) {
        throw new Error('Could not extract job description from this page');
      }

      // Start polling for results
      startPolling();

      // Send message to background script to perform evaluation
      chrome.runtime.sendMessage({
        action: 'evaluate',
        jobDescription: jobDescription,
        tabId: currentTab.id,
        url: currentTab.url
      }).then(response => {
        if (response.error) {
          throw new Error(response.error);
        }

        if (response.status === 'in_progress') {
          // Already being handled by polling
          return;
        }

        // Display results immediately if available
        displayResults(response);
      }).catch(error => {
        stopPolling();
        evaluateBtn.disabled = false;
        evaluateBtn.textContent = 'Evaluate Job Posting';
        evaluateBtn.classList.remove('evaluating');
        alert(`Error: ${error.message}`);
      });

    } catch (error) {
      stopPolling();
      evaluateBtn.disabled = false;
      evaluateBtn.textContent = 'Evaluate Job Posting';
      evaluateBtn.classList.remove('evaluating');
      alert(`Error: ${error.message}`);
    }
  });

  // Cleanup on popup close
  window.addEventListener('beforeunload', () => {
    stopPolling();
  });
});

// Function to extract job description from the current page
function extractJobDescription() {
  // Get all text content from the page
  const body = document.body;

  // Try to find common job description containers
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

  // Fallback: get all visible text from body
  const text = body.innerText || body.textContent;
  return text.trim();
}
