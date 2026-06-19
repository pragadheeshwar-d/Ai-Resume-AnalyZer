# AI Resume Analyzer

A production-style resume analyzer built with plain HTML, CSS, JavaScript, and Node.js + Express.

## Features

- PDF and DOCX resume upload
- Resume text extraction
- ATS score calculation
- Job description matching
- Missing keyword detection
- Suggestions and weak-area insights
- OpenAI-powered enhancement with fallback keyword analysis
- Glassmorphism dashboard with dark/light mode
- Downloadable PDF report
- Local history of recent analyses

## Run locally

1. Install Node.js 18 or newer.
2. Open a terminal in this project folder.
3. Install dependencies:

```bash
npm install
```

4. Create a `.env` file from `.env.example`.
5. Add your OpenAI API key if you want AI-enhanced analysis:

```env
PORT=3000
OPENAI_API_KEY=your_key_here
OPENAI_MODEL=gpt-5.2
```

6. Start the server:

```bash
npm start
```

7. Open [http://localhost:3000](http://localhost:3000)

## Notes

- If no OpenAI API key is provided, the app automatically falls back to keyword-based analysis.
- Analysis history is stored locally in `data/history.json`.
"# Ai-Resume-AnalyZer" 
