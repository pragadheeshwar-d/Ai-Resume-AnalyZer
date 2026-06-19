const path = require("path");
const fs = require("fs");
const fsp = require("fs/promises");
const { randomUUID } = require("crypto");
const express = require("express");
const multer = require("multer");
const pdfParse = require("pdf-parse");
const mammoth = require("mammoth");
const dotenv = require("dotenv");
const OpenAI = require("openai");

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.join(__dirname, "data");
const HISTORY_FILE = path.join(DATA_DIR, "history.json");
const MAX_HISTORY_ITEMS = 10;
const openAIClient = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

const SECTION_ALIASES = {
  summary: [
    "summary",
    "professional summary",
    "career summary",
    "profile",
    "objective",
    "professional profile"
  ],
  skills: [
    "skills",
    "technical skills",
    "core competencies",
    "technologies",
    "toolkit",
    "expertise"
  ],
  experience: [
    "experience",
    "work experience",
    "professional experience",
    "employment history",
    "career experience"
  ],
  education: [
    "education",
    "academic background",
    "qualifications",
    "academics"
  ],
  projects: ["projects", "key projects", "personal projects", "selected projects"],
  certifications: ["certifications", "licenses", "courses", "training"]
};

const STOP_WORDS = new Set([
  "a",
  "about",
  "above",
  "after",
  "again",
  "against",
  "all",
  "am",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "before",
  "being",
  "below",
  "between",
  "both",
  "but",
  "by",
  "can",
  "candidate",
  "cv",
  "did",
  "do",
  "does",
  "doing",
  "down",
  "during",
  "each",
  "experience",
  "few",
  "for",
  "from",
  "further",
  "had",
  "has",
  "have",
  "having",
  "he",
  "her",
  "here",
  "hers",
  "herself",
  "him",
  "himself",
  "his",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "itself",
  "job",
  "just",
  "me",
  "more",
  "most",
  "my",
  "myself",
  "no",
  "nor",
  "not",
  "now",
  "of",
  "off",
  "on",
  "once",
  "only",
  "or",
  "other",
  "our",
  "ours",
  "ourselves",
  "out",
  "over",
  "own",
  "responsible",
  "resume",
  "role",
  "same",
  "she",
  "should",
  "so",
  "some",
  "such",
  "team",
  "than",
  "that",
  "the",
  "their",
  "theirs",
  "them",
  "themselves",
  "then",
  "there",
  "these",
  "they",
  "this",
  "those",
  "through",
  "to",
  "too",
  "under",
  "until",
  "up",
  "using",
  "used",
  "very",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "while",
  "who",
  "whom",
  "why",
  "with",
  "work",
  "working",
  "would",
  "you",
  "your",
  "yours",
  "yourself",
  "yourselves"
]);

const SKILL_LIBRARY = [
  "agile",
  "ai",
  "airflow",
  "analytics",
  "angular",
  "ansible",
  "api",
  "aws",
  "azure",
  "bash",
  "bigquery",
  "ci/cd",
  "css",
  "customer success",
  "cypress",
  "data analysis",
  "data engineering",
  "data science",
  "docker",
  "dynamodb",
  "elasticsearch",
  "express",
  "fastapi",
  "figma",
  "firebase",
  "flask",
  "gcp",
  "git",
  "github actions",
  "graphql",
  "html",
  "java",
  "javascript",
  "jira",
  "kubernetes",
  "langchain",
  "leadership",
  "machine learning",
  "mongodb",
  "mysql",
  "nest",
  "next.js",
  "node.js",
  "nosql",
  "openai",
  "pandas",
  "photoshop",
  "php",
  "postgresql",
  "power bi",
  "product management",
  "project management",
  "python",
  "pytorch",
  "react",
  "redis",
  "rest",
  "salesforce",
  "scrum",
  "seo",
  "sklearn",
  "sql",
  "tableau",
  "tailwind",
  "tensorflow",
  "terraform",
  "testing",
  "typescript",
  "ui/ux",
  "user research",
  "vue",
  "webpack"
];

const WEAK_PHRASES = [
  "responsible for",
  "worked on",
  "helped with",
  "assisted with",
  "participated in",
  "involved in",
  "tasked with"
];

const STRONG_ACTION_HINTS = [
  "built",
  "delivered",
  "launched",
  "improved",
  "optimized",
  "led",
  "designed",
  "automated"
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const extension = path.extname(file.originalname).toLowerCase();
    if (![".pdf", ".docx"].includes(extension)) {
      cb(new Error("Only PDF and DOCX resumes are supported."));
      return;
    }

    cb(null, true);
  }
});

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    mode: openAIClient ? "openai" : "fallback",
    timestamp: new Date().toISOString()
  });
});

app.get("/api/history", async (req, res) => {
  const items = await readHistory();
  res.json({ items });
});

app.post("/api/analyze", upload.single("resume"), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: "Upload a PDF or DOCX resume to continue." });
    return;
  }

  const jobDescription = normalizeText(req.body.jobDescription || "");
  const resumeText = await extractTextFromFile(req.file);

  if (!resumeText) {
    res.status(400).json({ error: "The resume could not be parsed into readable text." });
    return;
  }

  const analysis = await analyzeResume({
    fileName: req.file.originalname,
    mimeType: req.file.mimetype,
    resumeText,
    jobDescription
  });

  await saveHistory(analysis.historyEntry);

  res.json(analysis.response);
});

app.use((error, req, res, next) => {
  const statusCode = error instanceof multer.MulterError ? 400 : 500;
  res.status(statusCode).json({
    error: error.message || "Something went wrong while analyzing the resume."
  });
});

function normalizeText(text) {
  return String(text || "")
    .replace(/\u0000/g, " ")
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function uniqueList(items) {
  return [...new Set(items.filter(Boolean).map((item) => String(item).trim()).filter(Boolean))];
}

function extractEmail(text) {
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0] : "";
}

function extractPhone(text) {
  const match = text.match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3}\)?[\s-]?)\d{3}[\s-]?\d{4}/);
  return match ? match[0] : "";
}

function wordCount(text) {
  return normalizeText(text).split(/\s+/).filter(Boolean).length;
}

function countMatches(text, pattern) {
  const matches = text.match(pattern);
  return matches ? matches.length : 0;
}

function detectHeading(line) {
  const cleanLine = line.toLowerCase().replace(/[:|]/g, "").replace(/\s+/g, " ").trim();
  for (const [section, aliases] of Object.entries(SECTION_ALIASES)) {
    if (aliases.includes(cleanLine)) {
      return section;
    }
  }
  return "";
}

function parseSections(text) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const sections = {
    summary: "",
    skills: "",
    experience: "",
    education: "",
    projects: "",
    certifications: ""
  };

  let currentSection = "";

  for (const line of lines) {
    const section = detectHeading(line);
    if (section) {
      currentSection = section;
      continue;
    }

    if (currentSection) {
      sections[currentSection] += `${sections[currentSection] ? "\n" : ""}${line}`;
    }
  }

  const presence = {};
  for (const [section, aliases] of Object.entries(SECTION_ALIASES)) {
    const hasContent = Boolean(sections[section]);
    const hasHeading = aliases.some((alias) =>
      new RegExp(`(^|\\n)\\s*${escapeRegExp(alias)}\\s*:?($|\\n)`, "im").test(text)
    );
    presence[section] = hasContent || hasHeading;
  }

  presence.contact = Boolean(extractEmail(text) || extractPhone(text));

  return { sections, presence };
}

function buildSkillPattern(skill) {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(skill.toLowerCase())}([^a-z0-9]|$)`, "g");
}

function extractSkillMentions(text) {
  const lowerText = text.toLowerCase();
  return SKILL_LIBRARY.filter((skill) => buildSkillPattern(skill).test(lowerText)).sort((a, b) =>
    a.localeCompare(b)
  );
}

function buildKeywordMap(text) {
  const counts = new Map();
  const lowerText = text.toLowerCase();

  for (const skill of extractSkillMentions(text)) {
    const baseCount = countMatches(lowerText, buildSkillPattern(skill)) || 1;
    counts.set(skill, (counts.get(skill) || 0) + baseCount + 2);
  }

  const tokens = lowerText.match(/[a-z][a-z0-9+#./-]{2,}/g) || [];
  for (const token of tokens) {
    if (STOP_WORDS.has(token)) {
      continue;
    }
    counts.set(token, (counts.get(token) || 0) + 1);
  }

  return counts;
}

function extractKeywords(text, limit = 20) {
  return [...buildKeywordMap(text).entries()]
    .sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)
    .map(([keyword]) => keyword)
    .slice(0, limit);
}

function calculateSectionCompleteness(presence) {
  let score = 0;
  score += presence.contact ? 10 : 0;
  score += presence.summary ? 10 : 0;
  score += presence.skills ? 25 : 0;
  score += presence.experience ? 25 : 0;
  score += presence.education ? 20 : 0;
  score += presence.projects ? 5 : 0;
  score += presence.certifications ? 5 : 0;
  return score;
}

function calculateFormattingScore(text, parsedSections) {
  const words = wordCount(text);
  const bullets = countMatches(text, /^[\s]*[-*•]/gm);
  const shortLines = countMatches(text, /^.{1,90}$/gm);
  const email = extractEmail(text);
  const phone = extractPhone(text);
  const headingCount = Object.values(parsedSections.presence).filter(Boolean).length;
  let score = 0;

  if (words >= 250 && words <= 1200) {
    score += 6;
  } else if (words >= 150) {
    score += 3;
  }

  if (bullets >= 4) {
    score += 5;
  } else if (bullets > 0) {
    score += 2;
  }

  if (headingCount >= 5) {
    score += 4;
  } else if (headingCount >= 3) {
    score += 2;
  }

  if (email && phone) {
    score += 3;
  } else if (email || phone) {
    score += 1;
  }

  if (shortLines >= 10) {
    score += 2;
  }

  return Math.min(score, 20);
}

function calculateKeywordMatch(resumeKeywords, jobKeywords, skillsFound) {
  if (!jobKeywords.length) {
    return Math.min(100, 48 + skillsFound.length * 4);
  }

  const resumeSet = new Set(resumeKeywords.map((keyword) => keyword.toLowerCase()));
  const overlap = jobKeywords.filter((keyword) => resumeSet.has(keyword.toLowerCase()));
  const base = (overlap.length / jobKeywords.length) * 100;
  const densityBonus = Math.min(10, overlap.length * 1.8);
  return Math.min(100, Math.round(base + densityBonus));
}

function calculateJobMatch(resumeKeywords, jobKeywords) {
  if (!jobKeywords.length) {
    return null;
  }

  const resumeSet = new Set(resumeKeywords.map((keyword) => keyword.toLowerCase()));
  const overlap = jobKeywords.filter((keyword) => resumeSet.has(keyword.toLowerCase()));
  const ratio = overlap.length / jobKeywords.length;
  return Math.min(100, Math.round(ratio * 85 + Math.min(15, overlap.length * 2)));
}

function listMissingSections(presence) {
  const labels = {
    summary: "Summary",
    skills: "Skills",
    experience: "Experience",
    education: "Education",
    projects: "Projects",
    certifications: "Certifications",
    contact: "Contact"
  };

  return Object.entries(presence)
    .filter(([, isPresent]) => !isPresent)
    .map(([key]) => labels[key]);
}

function buildWordingSuggestions(text) {
  const lowerText = text.toLowerCase();
  const foundWeakPhrases = WEAK_PHRASES.filter((phrase) => lowerText.includes(phrase));
  if (!foundWeakPhrases.length) {
    return [];
  }

  return [
    `Swap generic phrases like "${foundWeakPhrases.slice(0, 2).join('" and "')}" for stronger action verbs such as ${STRONG_ACTION_HINTS.slice(0, 4).join(", ")}.`
  ];
}

function buildWeakAreas({
  missingSections,
  missingKeywords,
  formattingScore,
  sectionCompleteness,
  experienceText,
  summaryText
}) {
  const weakAreas = [];

  if (missingSections.length) {
    weakAreas.push({
      title: "Missing structure",
      detail: `Add clearly labeled sections for ${missingSections.slice(0, 3).join(", ")} to improve ATS parsing and recruiter scanability.`
    });
  }

  if (missingKeywords.length) {
    weakAreas.push({
      title: "Keyword gap",
      detail: `The resume is not yet aligned with terms such as ${missingKeywords.slice(0, 5).join(", ")} that appear in the job description.`
    });
  }

  if (formattingScore < 12) {
    weakAreas.push({
      title: "Formatting signals",
      detail: "Use concise bullets, consistent headings, and a cleaner visual hierarchy so ATS parsers can read the document more reliably."
    });
  }

  if (sectionCompleteness < 70) {
    weakAreas.push({
      title: "Section coverage",
      detail: "The resume is missing some of the core blocks recruiters expect, which lowers both ATS readiness and confidence during manual review."
    });
  }

  if (experienceText && !/\b\d+[%+x]?\b/.test(experienceText)) {
    weakAreas.push({
      title: "Impact proof",
      detail: "Experience bullets would be stronger with measurable outcomes like revenue, time saved, user growth, or efficiency gains."
    });
  }

  if (!summaryText) {
    weakAreas.push({
      title: "Top-of-resume positioning",
      detail: "A short professional summary can frame your value proposition before recruiters scan the rest of the document."
    });
  }

  return weakAreas.slice(0, 4);
}

function buildSuggestions({
  missingSections,
  missingKeywords,
  sections,
  formattingScore,
  jobMatchPercentage,
  text
}) {
  const suggestions = [];

  if (missingSections.length) {
    suggestions.push(
      `Create dedicated ${missingSections.slice(0, 3).join(", ")} section${missingSections.length > 1 ? "s" : ""} with clear headings to improve ATS extraction.`
    );
  }

  if (missingKeywords.length) {
    suggestions.push(
      `Add relevant role-specific keywords like ${missingKeywords.slice(0, 5).join(", ")} where they truthfully reflect your work.`
    );
  }

  if (sections.experience && !/\b\d+[%+x]?\b/.test(sections.experience)) {
    suggestions.push("Quantify achievements in the experience section with metrics, scope, or business outcomes.");
  }

  if (!sections.summary) {
    suggestions.push("Lead with a 2-3 line professional summary tailored to the target role.");
  }

  if (countMatches(text, /^[\s]*[-*•]/gm) < 3) {
    suggestions.push("Rewrite dense paragraphs into short result-oriented bullets for easier recruiter scanning.");
  }

  if (formattingScore < 12) {
    suggestions.push("Use consistent date formatting, spacing, and section order to improve ATS compatibility.");
  }

  if (jobMatchPercentage !== null && jobMatchPercentage < 65) {
    suggestions.push("Mirror the language of the job description more closely, especially for tools, platforms, and leadership scope.");
  }

  return uniqueList([...suggestions, ...buildWordingSuggestions(text)]).slice(0, 6);
}

function createExecutiveSummary({
  atsScore,
  skillsFound,
  missingSections,
  missingKeywords,
  jobMatchPercentage
}) {
  const leadingSkills = skillsFound.slice(0, 4).join(", ") || "general transferable strengths";
  const structureNote = missingSections.length
    ? `The biggest structural gap is ${missingSections.slice(0, 2).join(" and ")} coverage.`
    : "Core ATS-friendly sections are present.";
  const keywordNote = missingKeywords.length
    ? `Key opportunities include stronger alignment with ${missingKeywords.slice(0, 4).join(", ")}.`
    : "Keyword alignment is already in a healthy range.";
  const matchNote =
    jobMatchPercentage === null ? "Add a job description to unlock role-specific matching." : `Current job match is ${jobMatchPercentage}%.`;

  return `ATS readiness is ${atsScore}/100. The resume currently showcases ${leadingSkills}. ${structureNote} ${keywordNote} ${matchNote}`;
}

function sanitizeOpenAIJson(rawText) {
  return String(rawText || "")
    .trim()
    .replace(/^```json/i, "")
    .replace(/^```/, "")
    .replace(/```$/, "")
    .trim();
}

async function getOpenAIEnhancement({ resumeText, jobDescription, ruleBasedSnapshot }) {
  if (!openAIClient) {
    return null;
  }

  const response = await openAIClient.responses.create({
    model: process.env.OPENAI_MODEL || "gpt-5.2",
    input: [
      {
        role: "system",
        content: [
          {
            type: "input_text",
            text:
              "You are an expert resume reviewer and ATS analyst. Return concise, practical JSON only."
          }
        ]
      },
      {
        role: "user",
        content: [
          {
            type: "input_text",
            text: [
              "Analyze the following resume for ATS readiness and job fit.",
              "",
              `Job description:\n${jobDescription || "Not provided."}`,
              "",
              `Rule-based snapshot:\n${JSON.stringify(ruleBasedSnapshot, null, 2)}`,
              "",
              `Resume:\n${resumeText.slice(0, 12000)}`
            ].join("\n")
          }
        ]
      }
    ],
    text: {
      format: {
        type: "json_schema",
        name: "resume_analysis",
        strict: true,
        schema: {
          type: "object",
          additionalProperties: false,
          properties: {
            executiveSummary: { type: "string" },
            missingSkills: {
              type: "array",
              items: { type: "string" }
            },
            suggestions: {
              type: "array",
              items: { type: "string" }
            },
            weakAreas: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  title: { type: "string" },
                  detail: { type: "string" }
                },
                required: ["title", "detail"]
              }
            },
            toneImprovements: {
              type: "array",
              items: { type: "string" }
            }
          },
          required: [
            "executiveSummary",
            "missingSkills",
            "suggestions",
            "weakAreas",
            "toneImprovements"
          ]
        }
      }
    },
    max_output_tokens: 900
  });

  const parsed = JSON.parse(sanitizeOpenAIJson(response.output_text));
  return {
    executiveSummary: typeof parsed.executiveSummary === "string" ? parsed.executiveSummary.trim() : "",
    missingSkills: Array.isArray(parsed.missingSkills) ? parsed.missingSkills : [],
    suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions : [],
    weakAreas: Array.isArray(parsed.weakAreas) ? parsed.weakAreas : [],
    toneImprovements: Array.isArray(parsed.toneImprovements) ? parsed.toneImprovements : []
  };
}

async function analyzeResume({ fileName, mimeType, resumeText, jobDescription }) {
  const parsedSections = parseSections(resumeText);
  const skillsFound = extractSkillMentions(resumeText);
  const resumeKeywords = extractKeywords(resumeText, 22);
  const resumeSignalSet = new Set([...resumeKeywords, ...skillsFound].map((item) => item.toLowerCase()));
  const jobKeywords = extractKeywords(jobDescription, 18);
  const missingSections = listMissingSections(parsedSections.presence);
  const missingKeywords = jobKeywords.filter(
    (keyword) => !resumeSignalSet.has(keyword.toLowerCase())
  );
  const sectionCompleteness = calculateSectionCompleteness(parsedSections.presence);
  const formattingScore = calculateFormattingScore(resumeText, parsedSections);
  const keywordMatch = calculateKeywordMatch(resumeKeywords, jobKeywords, skillsFound);
  const atsScore = Math.round(sectionCompleteness * 0.35 + formattingScore * 5 * 0.2 + keywordMatch * 0.45);
  const jobMatchPercentage = calculateJobMatch(
    uniqueList([...resumeKeywords, ...skillsFound]),
    uniqueList([...jobKeywords, ...extractSkillMentions(jobDescription)])
  );
  const weakAreas = buildWeakAreas({
    missingSections,
    missingKeywords,
    formattingScore,
    sectionCompleteness,
    experienceText: parsedSections.sections.experience,
    summaryText: parsedSections.sections.summary
  });
  const suggestions = buildSuggestions({
    missingSections,
    missingKeywords,
    sections: parsedSections.sections,
    formattingScore,
    jobMatchPercentage,
    text: resumeText
  });

  const ruleBasedSnapshot = {
    atsScore,
    jobMatchPercentage,
    sectionCompleteness,
    formattingScore,
    keywordMatch,
    skillsFound,
    missingSections,
    missingKeywords,
    suggestions,
    weakAreas
  };

  let aiEnhancement = null;
  try {
    aiEnhancement = await getOpenAIEnhancement({
      resumeText,
      jobDescription,
      ruleBasedSnapshot
    });
  } catch (error) {
    aiEnhancement = null;
  }

  const mergedMissingKeywords = uniqueList([
    ...missingKeywords,
    ...(aiEnhancement ? aiEnhancement.missingSkills : [])
  ]);
  const mergedSuggestions = uniqueList([
    ...suggestions,
    ...(aiEnhancement ? aiEnhancement.suggestions : []),
    ...(aiEnhancement ? aiEnhancement.toneImprovements : [])
  ]).slice(0, 8);
  const mergedWeakAreas = uniqueList(
    [
      ...weakAreas.map((item) => JSON.stringify(item)),
      ...((aiEnhancement ? aiEnhancement.weakAreas : []) || []).map((item) =>
        JSON.stringify({
          title: item.title || "Opportunity",
          detail: item.detail || "Refine this section for stronger positioning."
        })
      )
    ].filter(Boolean)
  ).map((item) => JSON.parse(item));

  const executiveSummary =
    (aiEnhancement && aiEnhancement.executiveSummary) ||
    createExecutiveSummary({
      atsScore,
      skillsFound,
      missingSections,
      missingKeywords: mergedMissingKeywords,
      jobMatchPercentage
    });

  const analyzedAt = new Date().toISOString();
  const analysisId = randomUUID();

  const response = {
    id: analysisId,
    meta: {
      fileName,
      mimeType,
      analyzedAt,
      usedAI: Boolean(aiEnhancement),
      wordCount: wordCount(resumeText),
      analysisMode: aiEnhancement ? "OpenAI-enhanced" : "Keyword fallback"
    },
    atsScore,
    matchPercentage: jobMatchPercentage,
    scoreBreakdown: {
      keywordMatch,
      formatting: formattingScore * 5,
      sectionCompleteness
    },
    sections: parsedSections.presence,
    extractedSections: parsedSections.sections,
    contact: {
      email: extractEmail(resumeText),
      phone: extractPhone(resumeText)
    },
    skillsFound,
    resumeKeywords,
    jobDescriptionKeywords: jobKeywords,
    missingSections,
    missingKeywords: mergedMissingKeywords,
    suggestions: mergedSuggestions,
    weakAreas: mergedWeakAreas.slice(0, 5),
    executiveSummary
  };

  const historyEntry = {
    id: analysisId,
    fileName,
    analyzedAt,
    atsScore,
    matchPercentage: jobMatchPercentage,
    usedAI: Boolean(aiEnhancement),
    analysisMode: aiEnhancement ? "OpenAI-enhanced" : "Keyword fallback",
    skillsPreview: skillsFound.slice(0, 4),
    missingKeywordsPreview: mergedMissingKeywords.slice(0, 4)
  };

  return { response, historyEntry };
}

async function extractTextFromFile(file) {
  const extension = path.extname(file.originalname).toLowerCase();
  if (extension === ".pdf") {
    const parsed = await pdfParse(file.buffer);
    return normalizeText(parsed.text);
  }

  if (extension === ".docx") {
    const parsed = await mammoth.extractRawText({ buffer: file.buffer });
    return normalizeText(parsed.value);
  }

  throw new Error("Unsupported file type.");
}

async function ensureHistoryStore() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  if (!fs.existsSync(HISTORY_FILE)) {
    await fsp.writeFile(HISTORY_FILE, "[]", "utf8");
  }
}

async function readHistory() {
  await ensureHistoryStore();
  const raw = await fsp.readFile(HISTORY_FILE, "utf8");
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data) ? data : [];
  } catch (error) {
    return [];
  }
}

async function saveHistory(entry) {
  const history = await readHistory();
  history.unshift(entry);
  const trimmed = history.slice(0, MAX_HISTORY_ITEMS);
  await fsp.writeFile(HISTORY_FILE, JSON.stringify(trimmed, null, 2), "utf8");
}

ensureHistoryStore()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Resume Analyzer running at http://localhost:${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Failed to initialize data store.", error);
    process.exit(1);
  });
