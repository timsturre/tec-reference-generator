
console.log("TEC REFERENCE GENERATOR - VERSION 0.6");

const textarea = document.getElementById("dois");
const count = document.getElementById("input-count");
const statusEl = document.getElementById("status");
const generateButton = document.getElementById("generate");
const resultsSection = document.getElementById("results-section");
const resultsEl = document.getElementById("results");

let currentResults = [];

const requiredFields = ["title", "authors", "journal", "year"];

const fieldLabels = {
  title: "title",
  authors: "authors / organisation",
  journal: "journal / publisher",
  year: "year"
};

function normalizeDoi(input) {
  let doi = input.trim();
  doi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  doi = doi.replace(/^(?:dx\.)?doi\.org\//i, "");
  doi = doi.replace(/^doi:\s*/i, "");
  return doi.replace(/[.,;:!?]+$/, "").trim();
}

function normalizeUrl(input) {
  let url = input.trim();

  url = url.replace(/[.,;:!?]+$/, "");

  while (
    url.endsWith(")") &&
    (url.match(/\)/g) || []).length >
    (url.match(/\(/g) || []).length
  ) {
    url = url.slice(0, -1);
  }

  while (
    url.endsWith("]") &&
    (url.match(/\]/g) || []).length >
    (url.match(/\[/g) || []).length
  ) {
    url = url.slice(0, -1);
  }

  return url;
}

function isDoiUrl(url) {
  return /(?:doi\.org\/|^10\.\d{4,9}\/)/i.test(url);
}

function getSources() {
  const text = textarea.value;
  const found = [];

  const doiPattern = /10\.\d{4,9}\/[^\s<>"']+/gi;
  const urlPattern = /https?:\/\/[^\s<>"']+/gi;

  for (const match of text.matchAll(doiPattern)) {
    const value = normalizeDoi(match[0]);

    found.push({
      type: "doi",
      value,
      position: match.index
    });
  }

  for (const match of text.matchAll(urlPattern)) {
    const url = normalizeUrl(match[0]);

    if (isDoiUrl(url)) {
      continue;
    }

    found.push({
      type: "web",
      value: url,
      position: match.index
    });
  }

  found.sort((a, b) => a.position - b.position);

  const unique = new Map();

  found.forEach(source => {
    const key = source.type === "doi"
      ? `doi:${source.value.toLowerCase()}`
      : `web:${source.value.replace(/\/$/, "").toLowerCase()}`;

    if (!unique.has(key)) {
      unique.set(key, {
        type: source.type,
        value: source.value
      });
    }
  });

  return Array.from(unique.values());
}

function updateCount() {
  const sources = getSources();
  const dois = sources.filter(item => item.type === "doi").length;
  const websites = sources.filter(item => item.type === "web").length;

  count.textContent =
    `${sources.length} source(s) · ${dois} DOI(s) · ${websites} webpage(s)`;
}

textarea.addEventListener("input", updateCount);

document.getElementById("clear").addEventListener("click", () => {
  textarea.value = "";
  updateCount();
  statusEl.textContent = "";
  textarea.focus();
});

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

function cleanMetadata(value) {
  const text = String(value ?? "").trim();

  const unavailableValues = [
    "Title not available",
    "Authors not available",
    "Journal not available",
    "Year not available",
    "Institution not available"
  ];

  return unavailableValues.includes(text) ? "" : text;
}

function prepareReference(ref) {
  const sourceUrl = ref.source_url || ref.doi_url || "";

  return {
    ...ref,
    title: cleanMetadata(ref.title),
    authors: cleanMetadata(ref.authors),
    journal: cleanMetadata(ref.journal),
    year: cleanMetadata(ref.year),
    institution: cleanMetadata(ref.institution),
    doi_url: cleanMetadata(ref.doi_url),
    source_url: sourceUrl,
    manually_edited: false
  };
}

function getMissingFields(ref) {
  return requiredFields.filter(field => !String(ref[field] ?? "").trim());
}

function referenceUrl(ref) {
  if (ref.doi_url) {
    const url = new URL(ref.doi_url);
    url.searchParams.set("utm_source", "erlenmeyercollective.com");
    return url.toString();
  }

  return ref.source_url || "";
}

function updateCardStatus(card, ref) {
  const missing = getMissingFields(ref);
  const badge = card.querySelector("[data-completion]");
  const missingNote = card.querySelector("[data-missing]");
  const editedNote = card.querySelector("[data-edited]");

  if (!badge) return;

  if (missing.length === 0) {
    badge.textContent = "Complete";
    badge.className = "completion-badge complete";
    missingNote.textContent = "All essential metadata is available.";
  } else {
    badge.textContent = "Incomplete";
    badge.className = "completion-badge incomplete";

    missingNote.textContent =
      `Missing: ${missing.map(field => fieldLabels[field]).join(", ")}`;
  }

  editedNote.hidden = !ref.manually_edited;

  card.querySelectorAll("[data-field]").forEach(input => {
    const field = input.dataset.field;
    const isMissing =
      requiredFields.includes(field) &&
      !String(ref[field] ?? "").trim();

    input.classList.toggle("field-missing", isMissing);
  });
}


function updatePreview(card, ref) {
  const preview = card.querySelector("[data-preview]");
  const title = escapeHtml(ref.title || "Untitled source");
  const url = ref.source_url || ref.doi_url || "";
  const safeUrl = escapeHtml(url);

  const linkedTitle = url
    ? `<a href="${safeUrl}" target="_blank" rel="noopener">${title}</a>`
    : title;

  const authorDetails = [
    ref.authors,
    [ref.journal, ref.year].filter(Boolean).join(", ")
  ].filter(Boolean).map(escapeHtml).join(" · ");

  preview.innerHTML = `
    <h3 class="ref-title">${linkedTitle}</h3>
    ${ref.institution
      ? `<div class="ref-institution">${escapeHtml(ref.institution)}</div>`
      : ""}
    ${authorDetails
      ? `<div class="ref-authors">${authorDetails}</div>`
      : ""}
    ${url
      ? `<div class="ref-url">${safeUrl}</div>`
      : ""}
  `;
}


function plainText(ref, number = 1) {
  const title = ref.title.trim() || "Untitled source";

  const authorDetails = [
    ref.authors,
    [ref.journal, ref.year].filter(Boolean).join(", ")
  ].filter(Boolean).join(" · ");

  const lines = [
    `${String(number).padStart(2, "0")}. ${title}`,
    ref.institution,
    authorDetails
  ];

  const url = referenceUrl(ref);

  if (url) {
    lines.push(`${ref.doi_url ? "DOI" : "URL"}: ${url}`);
  }

  return lines.filter(Boolean).join("\n");
}

function htmlText(ref, number = 1) {
  const title = escapeHtml(ref.title.trim() || "Untitled source");
  const institution = escapeHtml(ref.institution);
  const authors = escapeHtml(ref.authors);
  const journalYear = escapeHtml(
    [ref.journal, ref.year].filter(Boolean).join(", ")
  );

  const url = escapeHtml(referenceUrl(ref));

  const linkedTitle = url
    ? `<a href="${url}" style="color:inherit;text-decoration:none;"><strong>${title}</strong></a>`
    : `<strong>${title}</strong>`;

  const authorDetails = [
    authors,
    journalYear
  ].filter(Boolean).join(" · ");

  return `
    <p style="margin:0 0 12px 0; line-height:1.45;">
      <span style="color:#999999;">${String(number).padStart(2, "0")}.</span>
      ${linkedTitle}<br>
      ${institution ? `${institution}<br>` : ""}
      ${authorDetails ? `<em>${authorDetails}</em>` : ""}
    </p>
  `;
}

async function copyRichText(refs, startNumber = 1) {
  const plain = refs
    .map((ref, index) => plainText(ref, startNumber + index))
    .join("\n\n");

  const html = refs
    .map((ref, index) => htmlText(ref, startNumber + index))
    .join(
      '<hr style="border:0;border-top:1px solid #dddddd;margin:16px 0;">'
    );

  if (navigator.clipboard && window.ClipboardItem) {
    const item = new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([plain], { type: "text/plain" })
    });

    await navigator.clipboard.write([item]);
  } else {
    await navigator.clipboard.writeText(plain);
  }
}

function createEditableField(label, field, value, placeholder = "") {
  const id = `field-${resultsEl.children.length}-${field}`;

  return `
    <div class="edit-field">
      <label for="${id}">${label}</label>
      <input
        id="${id}"
        type="text"
        data-field="${field}"
        value="${escapeHtml(value)}"
        placeholder="${escapeHtml(placeholder)}"
      >
    </div>
  `;
}


function renderResults(items) {
  resultsEl.innerHTML = "";
  let sourceNumber = 0;

  items.forEach((ref, index) => {
    const card = document.createElement("article");

    if (ref.error && !ref.source_url) {
      card.className = "reference-card error";
      card.innerHTML = `
        <strong>${escapeHtml(ref.requested_doi || "Source")}</strong>
        <p>${escapeHtml(ref.error)}</p>
      `;
      resultsEl.appendChild(card);
      return;
    }

    sourceNumber++;
    card.className = "reference-card";

    const sourceLabel = ref.source_type === "doi"
      ? "Scientific publication"
      : "Web source";

    card.innerHTML = `
      <div class="card-header">
        <div>
          <span class="ref-number">
            ${String(sourceNumber).padStart(2, "0")}
          </span>
          <span class="source-type">${sourceLabel}</span>
        </div>

        <div class="card-status">
          <span data-completion class="completion-badge"></span>
          <span data-edited class="edited-note" hidden>
            Manually edited
          </span>
        </div>
      </div>

      <div class="card-preview" data-preview></div>

      <div class="missing-note" data-missing></div>

      <div class="edit-fields" hidden>
        ${createEditableField("Title *", "title", ref.title, "Publication or webpage title")}

        ${createEditableField("Authors / organisation *", "authors", ref.authors, "Authors or organisation")}

        <div class="edit-grid">
          ${createEditableField("Journal / publisher *", "journal", ref.journal, "Journal or publisher")}
          ${createEditableField("Year *", "year", ref.year, "Publication year")}
        </div>

        ${createEditableField("Institution", "institution", ref.institution, "Optional")}

        ${createEditableField("DOI / URL", "source_url", ref.source_url, "Source URL")}
      </div>

      <div class="card-actions">
        <button
          class="button secondary small-button"
          data-edit
          type="button"
        >
          Edit
        </button>

        <button
          class="button primary small-button"
          data-save
          type="button"
          hidden
        >
          Save
        </button>

        <button
          class="button secondary small-button"
          data-copy="${index}"
          type="button"
        >
          Copy reference
        </button>
      </div>
    `;

    resultsEl.appendChild(card);

    updatePreview(card, ref);
    updateCardStatus(card, ref);

    // Metadata bewerken
    card.querySelectorAll("[data-field]").forEach(input => {
      input.addEventListener("input", () => {
        const field = input.dataset.field;
        ref[field] = input.value.trim();

        if (field === "source_url") {
          ref.doi_url = ref.source_type === "doi"
            ? input.value.trim()
            : "";
        }

        ref.manually_edited = true;
        updateCardStatus(card, ref);
      });
    });

    // Edit-modus openen
    const editButton = card.querySelector("[data-edit]");
    const saveButton = card.querySelector("[data-save]");
    const editFields = card.querySelector(".edit-fields");
    const preview = card.querySelector("[data-preview]");

    editButton.addEventListener("click", () => {
      editFields.hidden = false;
      preview.hidden = true;
      editButton.hidden = true;
      saveButton.hidden = false;
    });

    // Wijzigingen opslaan en terug naar weergave
    saveButton.addEventListener("click", () => {
      updatePreview(card, ref);
      updateCardStatus(card, ref);

      editFields.hidden = true;
      preview.hidden = false;
      editButton.hidden = false;
      saveButton.hidden = true;
    });
  });

  // Individuele referenties kopiëren
  resultsEl.querySelectorAll("[data-copy]").forEach(button => {
    button.addEventListener("click", async () => {
      const index = Number(button.dataset.copy);
      const ref = currentResults[index];

      const number = currentResults
        .slice(0, index + 1)
        .filter(item => !item.error || item.source_url).length;

      try {
        await copyRichText([ref], number);
        button.textContent = "Copied";
      } catch (error) {
        statusEl.textContent =
          `Could not copy reference: ${error.message}`;
      }

      setTimeout(() => {
        button.textContent = "Copy reference";
      }, 1300);
    });
  });
}


generateButton.addEventListener("click", async () => {
  const sources = getSources();

  if (!sources.length) {
    statusEl.textContent =
      "No DOI or webpage URL found. Paste a reference list containing at least one URL or DOI.";
    return;
  }

  if (sources.length > 50) {
    statusEl.textContent =
      "Please enter no more than 50 sources at a time.";
    return;
  }

  generateButton.disabled = true;
  generateButton.textContent = "Retrieving…";

  statusEl.textContent =
    `Retrieving metadata for ${sources.length} source(s)…`;

  try {
    const response = await fetch("/api/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sources })
    });

    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }

    const data = await response.json();

    currentResults = (data.results || []).map(prepareReference);

    renderResults(currentResults);
    resultsSection.hidden = false;

    const incomplete = currentResults.filter(
      item => getMissingFields(item).length > 0
    ).length;

    const failed = currentResults.filter(item => item.error).length;

    statusEl.textContent =
      `${currentResults.length} source(s) processed` +
      `${incomplete ? ` · ${incomplete} incomplete` : ""}` +
      `${failed ? ` · ${failed} retrieval issue(s)` : ""}.`;

    resultsSection.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

  } catch (error) {
    statusEl.textContent =
      `Could not generate references: ${error.message}`;
  } finally {
    generateButton.disabled = false;
    generateButton.textContent = "Generate references";
  }
});

document.getElementById("copy-all").addEventListener("click", async () => {
  const valid = currentResults.filter(
    item => !item.error || item.source_url
  );

  if (!valid.length) return;

  const button = document.getElementById("copy-all");

  try {
    await copyRichText(valid);
    button.textContent = "Copied";
  } catch (error) {
    statusEl.textContent =
      `Could not copy references: ${error.message}`;
  }

  setTimeout(() => {
    button.textContent = "Copy all";
  }, 1300);
});

updateCount();
