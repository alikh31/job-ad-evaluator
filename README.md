# Job Ad Evaluator

A Chrome extension that evaluates job postings against your resume using AI. Get instant match scores, identify gaps, and receive tailored suggestions.

## Features

- **Auto-evaluation**: Automatically analyzes job pages when loaded
- **Match Score**: Get a 0-100 score for each position
- **Quick Indicators**: Visual badges for location, visa, qualification, experience, skills, and salary
- **Key Gaps**: Highlighted summary of mismatches between your resume and the job
- **Tailored Summary**: AI-generated professional summary optimized for the specific role
- **Actionable Suggestions**: Specific recommendations to improve your resume
- **Persistent Cache**: Evaluations are cached per URL to save API costs

## Installation

### Install from Repository

1. Clone or download this repository
2. Open Chrome and navigate to `chrome://extensions/`
3. Enable "Developer mode" (toggle in the top right)
4. Click "Load unpacked"
5. Select the `job-ad-evaluator` directory
6. The extension will appear in your toolbar

### Configure Settings

1. Click the extension icon, then click the gear icon (⚙️)
2. **Resume**: Paste your resume content in the text area
3. **API Configuration**:
   - **Endpoint**: `https://api.openai.com/v1/chat/completions`
   - **Model**: `gpt-4o-mini` (or `gpt-4o`, `gpt-4`, etc.)
   - **API Token**: Your OpenAI API key
4. Click "Test API Connection" to verify
5. Click "Save Settings"

## Usage

**Auto Mode (Default):**
- Navigate to any job posting page
- The extension automatically evaluates the page
- Click the extension icon to view results

**Manual Mode:**
- Click the extension icon on any job page
- Click "Evaluate Job Posting" button
- View results in the popup

## Getting an OpenAI API Key

1. Visit [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
2. Sign in or create an account
3. Click "Create new secret key"
4. Copy and paste into extension settings

## Alternative LLM Providers

The extension supports any OpenAI-compatible API:

- **Local LLM** (LM Studio, Ollama): `http://localhost:1234/v1/chat/completions`
- **Azure OpenAI**: Update endpoint to your Azure resource URL
- **Other providers**: Use their OpenAI-compatible endpoint

## Troubleshooting

**"Could not extract job description"**
- Page format not recognized - works best on dedicated job posting pages

**"API request failed"**
- Verify API token and endpoint in settings
- Check you have API credits available
- Use "Test API Connection" to diagnose

**Cache not updating**
- Click "Re-evaluate Job Posting" to force a new evaluation
- Cache is per-URL and persists across browser sessions

## Privacy

- All data stored locally in Chrome storage
- API calls made directly from your browser to your configured LLM provider
- No third-party data collection

## License

MIT License
