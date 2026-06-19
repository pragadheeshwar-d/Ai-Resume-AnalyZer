const state = {
  file: null,
  analysis: null,
  progressTimer: null
};

const elements = {
  body: document.body,
  resumeInput: document.getElementById("resumeInput"),
  dropZone: document.getElementById("dropZone"),
  fileMeta: document.getElementById("fileMeta"),
  jobDescription: document.getElementById("jobDescription"),
  analyzeButton: document.getElementById("analyzeButton"),
  downloadButton: document.getElementById("downloadButton"),
  progressCard: document.getElementById("progressCard"),
  progressBar: document.getElementById("progressBar"),
  progressValue: document.getElementById("progressValue"),
  progressMessage: document.getElementById("progressMessage"),
  emptyState: document.getElementById("emptyState"),
  resultsContent: document.getElementById("resultsContent"),
  scoreCards: document.getElementById("scoreCards"),
  executiveSummary: document.getElementById("executiveSummary"),
  breakdownBars: document.getElementById("breakdownBars"),
  sectionCoverage: document.getElementById("sectionCoverage"),
  skillsFound: document.getElementById("skillsFound"),
  missingKeywords: document.getElementById("missingKeywords"),
  suggestionsList: document.getElementById("suggestionsList"),
  weakAreas: document.getElementById("weakAreas"),
  historyList: document.getElementById("historyList"),
  toast: document.getElementById("toast"),
  themeToggle: document.getElementById("themeToggle"),
  themeLabel: document.getElementById("themeLabel"),
  uploadStatus: document.getElementById("uploadStatus"),
  analysisModeChip: document.getElementById("analysisModeChip"),
  analysisDateLabel: document.getElementById("analysisDateLabel"),
  engineBadge: document.getElementById("engineBadge")
};

const sectionLabels = {
  contact: "Contact",
  summary: "Summary",
  skills: "Skills",
  experience: "Experience",
  education: "Education",
  projects: "Projects",
  certifications: "Certifications"
};

init();

function init() {
  bindEvents();
  applyStoredTheme();
  loadHistory();
  refreshEngineBadge();
}

function bindEvents() {
  elements.dropZone.addEventListener("click", () => elements.resumeInput.click());
  elements.dropZone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      elements.resumeInput.click();
    }
  });
  elements.resumeInput.addEventListener("change", (event) => handleFileSelection(event.target.files));
  elements.dropZone.addEventListener("dragover", (event) => {
    event.preventDefault();
    elements.dropZone.classList.add("active");
  });
  elements.dropZone.addEventListener("dragleave", () => elements.dropZone.classList.remove("active"));
  elements.dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    elements.dropZone.classList.remove("active");
    handleFileSelection(event.dataTransfer.files);
  });
  elements.analyzeButton.addEventListener("click", runAnalysis);
  elements.downloadButton.addEventListener("click", downloadReport);
  elements.themeToggle.addEventListener("click", toggleTheme);
}

function handleFileSelection(fileList) {
  const [file] = Array.from(fileList || []);
  if (!file) {
    return;
  }

  const valid = [".pdf", ".docx"].some((extension) => file.name.toLowerCase().endsWith(extension));
  if (!valid) {
    showToast("Please upload a PDF or DOCX resume.");
    return;
  }

  state.file = file;
  elements.fileMeta.classList.remove("hidden");
  elements.fileMeta.innerHTML = `
    <strong>${escapeHtml(file.name)}</strong><br />
    <span>${formatFileSize(file.size)} - Ready for analysis</span>
  `;
  elements.uploadStatus.textContent = "File selected";
}

async function runAnalysis() {
  if (!state.file) {
    showToast("Select a resume file before starting the analysis.");
    return;
  }

  const formData = new FormData();
  formData.append("resume", state.file);
  formData.append("jobDescription", elements.jobDescription.value.trim());

  setLoadingState(true);
  startProgress();

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      body: formData
    });

    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || "Analysis failed.");
    }

    finishProgress(true);
    state.analysis = payload;
    renderAnalysis(payload);
    elements.downloadButton.disabled = false;
    refreshEngineBadge(payload.meta.analysisMode);
    loadHistory();
    showToast("Analysis complete. Your dashboard is ready.");
  } catch (error) {
    finishProgress(false);
    showToast(error.message || "Something went wrong while analyzing the resume.");
  } finally {
    setLoadingState(false);
  }
}

function setLoadingState(isLoading) {
  elements.analyzeButton.disabled = isLoading;
  elements.analyzeButton.textContent = isLoading ? "Analyzing..." : "Analyze Resume";
}

function startProgress() {
  clearInterval(state.progressTimer);
  elements.progressCard.classList.remove("hidden");
  updateProgress(6, "Uploading document and extracting text...");
  let current = 6;

  state.progressTimer = window.setInterval(() => {
    current = Math.min(92, current + (current < 44 ? 9 : current < 72 ? 6 : 2));
    updateProgress(current, progressCopy(current));
  }, 320);
}

function finishProgress(success) {
  clearInterval(state.progressTimer);
  updateProgress(100, success ? "Analysis complete." : "Analysis stopped.");
  window.setTimeout(() => {
    if (success) {
      elements.progressCard.classList.add("hidden");
    }
  }, 900);
}

function updateProgress(value, message) {
  elements.progressBar.style.width = `${value}%`;
  elements.progressValue.textContent = `${Math.round(value)}%`;
  elements.progressMessage.textContent = message;
}

function progressCopy(value) {
  if (value < 30) {
    return "Extracting resume text and validating file structure...";
  }
  if (value < 60) {
    return "Detecting sections, skills, keywords, and formatting signals...";
  }
  if (value < 88) {
    return "Scoring ATS readiness and computing job match coverage...";
  }
  return "Polishing suggestions and preparing the dashboard...";
}

function renderAnalysis(data) {
  elements.emptyState.classList.add("hidden");
  elements.resultsContent.classList.remove("hidden");
  elements.analysisModeChip.textContent = data.meta.analysisMode;
  elements.analysisDateLabel.textContent = formatDate(data.meta.analyzedAt);
  elements.executiveSummary.textContent = data.executiveSummary;

  renderScoreCards(data);
  renderBreakdown(data.scoreBreakdown);
  renderSectionCoverage(data.sections);
  renderChipCloud(elements.skillsFound, data.skillsFound, "No recognizable skills were detected yet.");
  renderChipCloud(elements.missingKeywords, data.missingKeywords, "No major keyword gaps found.", true);
  renderList(elements.suggestionsList, data.suggestions, "Suggestions will appear here after analysis.");
  renderWeakAreas(data.weakAreas);
}

function renderScoreCards(data) {
  const cards = [
    {
      label: "ATS Score",
      value: `${data.atsScore}`,
      note: "Overall compatibility"
    },
    {
      label: "Job Match",
      value: data.matchPercentage === null ? "--" : `${data.matchPercentage}%`,
      note: data.matchPercentage === null ? "Paste a JD to calculate" : "Resume-to-role alignment"
    },
    {
      label: "Keywords",
      value: `${data.resumeKeywords.length}`,
      note: "Resume signals extracted"
    },
    {
      label: "Word Count",
      value: `${data.meta.wordCount}`,
      note: data.meta.usedAI ? "AI-enhanced review" : "Fallback analysis active"
    }
  ];

  elements.scoreCards.innerHTML = cards
    .map(
      (card) => `
        <article class="score-card">
          <span>${escapeHtml(card.label)}</span>
          <strong>${escapeHtml(card.value)}</strong>
          <small>${escapeHtml(card.note)}</small>
        </article>
      `
    )
    .join("");
}

function renderBreakdown(breakdown) {
  const items = [
    ["Keyword Match", breakdown.keywordMatch],
    ["Formatting", breakdown.formatting],
    ["Section Completeness", breakdown.sectionCompleteness]
  ];

  elements.breakdownBars.innerHTML = items
    .map(
      ([label, value]) => `
        <div class="bar-group">
          <div class="bar-label">
            <span>${escapeHtml(label)}</span>
            <strong>${Math.round(value)}%</strong>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width:${Math.max(4, Math.round(value))}%"></div>
          </div>
        </div>
      `
    )
    .join("");
}

function renderSectionCoverage(sections) {
  elements.sectionCoverage.innerHTML = Object.entries(sectionLabels)
    .map(([key, label]) => {
      const present = Boolean(sections[key]);
      return `
        <div class="section-pill">
          <span>${escapeHtml(label)}</span>
          <strong class="${present ? "success" : "warning"}">${present ? "Detected" : "Missing"}</strong>
        </div>
      `;
    })
    .join("");
}

function renderChipCloud(container, items, emptyText, warning = false) {
  if (!items || !items.length) {
    container.innerHTML = `<span class="empty-inline">${escapeHtml(emptyText)}</span>`;
    return;
  }

  container.innerHTML = items
    .map(
      (item) => `<span class="chip ${warning ? "warning" : ""}">${escapeHtml(item)}</span>`
    )
    .join("");
}

function renderList(container, items, emptyText) {
  if (!items || !items.length) {
    container.innerHTML = `<div class="empty-inline">${escapeHtml(emptyText)}</div>`;
    return;
  }

  container.innerHTML = items
    .map((item) => `<div class="insight-item">${escapeHtml(item)}</div>`)
    .join("");
}

function renderWeakAreas(items) {
  if (!items || !items.length) {
    elements.weakAreas.innerHTML = `<div class="empty-inline">No major weak areas were flagged.</div>`;
    return;
  }

  elements.weakAreas.innerHTML = items
    .map(
      (item) => `
        <article class="weak-card">
          <h4>${escapeHtml(item.title || "Opportunity")}</h4>
          <p>${escapeHtml(item.detail || "Refine this area for stronger positioning.")}</p>
        </article>
      `
    )
    .join("");
}

async function loadHistory() {
  try {
    const response = await fetch("/api/history");
    const payload = await response.json();
    renderHistory(payload.items || []);
  } catch (error) {
    elements.historyList.innerHTML =
      '<div class="history-empty">History is unavailable until the backend is running.</div>';
  }
}

function renderHistory(items) {
  if (!items.length) {
    elements.historyList.innerHTML =
      '<div class="history-empty">No analyses yet. Your recent results will appear here.</div>';
    return;
  }

  elements.historyList.innerHTML = items
    .map(
      (item) => `
        <article class="history-item">
          <div class="history-top">
            <strong>${escapeHtml(item.fileName)}</strong>
            <span class="status-chip">${item.atsScore}/100</span>
          </div>
          <div class="history-bottom">
            <span>${escapeHtml(formatDate(item.analyzedAt))}</span>
            <strong>${item.matchPercentage === null ? "No JD" : `${item.matchPercentage}% match`}</strong>
          </div>
        </article>
      `
    )
    .join("");
}

function downloadReport() {
  if (!state.analysis) {
    showToast("Run an analysis first so there is something to export.");
    return;
  }

  if (!window.jspdf || !window.jspdf.jsPDF) {
    showToast("PDF generation library is still loading. Try again in a moment.");
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const margin = 48;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - margin * 2;
  let y = margin;

  const addLine = (text, size = 11, color = [40, 36, 30], gap = 18) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(text, contentWidth);
    if (y + lines.length * gap > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
    doc.text(lines, margin, y);
    y += lines.length * gap + 6;
  };

  const addHeading = (text) => {
    if (y > pageHeight - 120) {
      doc.addPage();
      y = margin;
    }
    doc.setFont("times", "bold");
    doc.setFontSize(24);
    doc.setTextColor(133, 94, 31);
    doc.text(text, margin, y);
    y += 26;
  };

  addHeading("Resume Analysis Report");
  addLine(`File: ${state.analysis.meta.fileName}`, 11);
  addLine(`Generated: ${formatDate(state.analysis.meta.analyzedAt)}`, 11);
  addLine(`Analysis mode: ${state.analysis.meta.analysisMode}`, 11);
  addLine(
    `ATS Score: ${state.analysis.atsScore}/100 | Job Match: ${
      state.analysis.matchPercentage === null ? "Not calculated" : `${state.analysis.matchPercentage}%`
    }`,
    12,
    [15, 15, 15]
  );

  addHeading("Executive Summary");
  addLine(state.analysis.executiveSummary, 11);

  addHeading("Skills Found");
  addLine(state.analysis.skillsFound.join(", ") || "No major skills detected.", 11);

  addHeading("Missing Keywords");
  addLine(state.analysis.missingKeywords.join(", ") || "No major keyword gaps detected.", 11);

  addHeading("Suggestions");
  state.analysis.suggestions.forEach((item, index) => addLine(`${index + 1}. ${item}`, 11));

  addHeading("Weak Areas");
  state.analysis.weakAreas.forEach((item) => addLine(`${item.title}: ${item.detail}`, 11));

  const fileBase = state.analysis.meta.fileName.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-");
  doc.save(`${fileBase || "resume"}-analysis-report.pdf`);
}

function toggleTheme() {
  const nextTheme = elements.body.dataset.theme === "dark" ? "light" : "dark";
  setTheme(nextTheme);
}

function applyStoredTheme() {
  const storedTheme = localStorage.getItem("resume-analyzer-theme");
  const preferredDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  setTheme(storedTheme || (preferredDark ? "dark" : "light"));
}

function setTheme(theme) {
  elements.body.dataset.theme = theme;
  elements.themeLabel.textContent = theme === "dark" ? "Dark Mode" : "Light Mode";
  localStorage.setItem("resume-analyzer-theme", theme);
}

function refreshEngineBadge(label = "Auto") {
  elements.engineBadge.textContent = label;
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.remove("hidden");
  window.clearTimeout(showToast.timeoutId);
  showToast.timeoutId = window.setTimeout(() => {
    elements.toast.classList.add("hidden");
  }, 3200);
}

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDate(value) {
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
