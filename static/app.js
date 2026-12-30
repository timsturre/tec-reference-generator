
console.log("TEC REFERENCE GENERATOR - VERSION 0.5");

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
  authors: "authors",
  journal: "journal",
  year: "year"
};

function normalizeDoi(input) {
  let doi = input.trim();
  doi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  doi = doi.replace(/^(?:dx\.)?doi\.org\//i, "");
  doi = doi.replace(/^doi:\s*/i, "");
  doi = doi.replace(/[.,;!?]+$/, "");
  return doi.trim();
}

function trackedDoiUrl(ref) {
  if (!ref.doi_url) return "";

  try {
    const url = new URL(ref.doi_url);
    url.searchParams.set(
      "utm_source",
      "erlenmeyercollective.com"
    );
    return url.toString();
  } catch {
    return ref.doi_url;
  }
}

function getDois() {
  const doiPattern = /10\.\d{4,9}\/[^\s<>"']+/gi;
  const matches = textarea.value.match(doiPattern) || [];
  const uniqueDois = new Map();

  matches.forEach(match => {
    let doi = match.trim();

    doi = doi.replace(/[.,;:!?]+$/, "");

    while (
      doi.endsWith(")") &&
      (doi.match(/\)/g) || []).length >
      (doi.match(/\(/g) || []).length
    ) {
      doi = doi.slice(0, -1);
    }

    while (
      doi.endsWith("]") &&
      (doi.match(/\]/g) || []).length >
      (doi.match(/\[/g) || []).length
    ) {
      doi = doi.slice(0, -1);
    }

    doi = normalizeDoi(doi);

    if (doi) {
      uniqueDois.set(doi.toLowerCase(), doi);
    }
  });

  return Array.from(uniqueDois.values());
}

function updateCount() {
  const total = getDois().length;
  count.textContent = `${total} DOI entr${total === 1 ? "y" : "ies"}`;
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
  return {
    ...ref,
    title: cleanMetadata(ref.title),
    authors: cleanMetadata(ref.authors),
    journal: cleanMetadata(ref.journal),
    year: cleanMetadata(ref.year),
    institution: cleanMetadata(ref.institution),
    doi_url: cleanMetadata(ref.doi_url),
    manually_edited: false
  };
}

function getMissingFields(ref) {
  return requiredFields.filter(field => !String(ref[field] ?? "").trim());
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

    const labels = missing.map(field => fieldLabels[field]);
    missingNote.textContent = `Missing: ${labels.join(", ")}`;
  }

  editedNote.hidden = !ref.manually_edited;

  card.querySelectorAll("[data-field]").forEach(input => {
    const field = input.dataset.field;
    const isMissing = requiredFields.includes(field) &&
      !String(ref[field] ?? "").trim();

    input.classList.toggle("field-missing", isMissing);
    input.closest(".edit-field")?.classList.toggle(
      "is-missing",
      isMissing
    );
  });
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

  if (ref.doi_url) {
    lines.push(`DOI: ${trackedDoiUrl(ref)}`);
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

  const trackedUrl = escapeHtml(trackedDoiUrl(ref));

  const linkedTitle = ref.doi_url
    ? `<a href="${trackedUrl}" style="color:inherit;text-decoration:none;"><strong>${title}</strong></a>`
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

    if (ref.error) {
      card.className = "reference-card error";
      card.innerHTML = `
        <strong>${escapeHtml(ref.requested_doi || "DOI")}</strong>
        <p>${escapeHtml(ref.error)}</p>
      `;
      resultsEl.appendChild(card);
      return;
    }

    sourceNumber++;

    card.className = "reference-card";

    card.innerHTML = `
      <div class="card-header">
        <span class="ref-number">
          ${String(sourceNumber).padStart(2, "0")}
        </span>

        <div class="card-status">
          <span data-completion class="completion-badge"></span>
          <span data-edited class="edited-note" hidden>
            Manually edited
          </span>
        </div>
      </div>

      <div class="edit-fields">
        ${createEditableField(
          "Title *",
          "title",
          ref.title,
          "Publication title"
        )}

        ${createEditableField(
          "Authors / organisation",
          "authors",
          ref.authors,
          "Authors or organisation"
        )}

        <div class="edit-grid">
          ${createEditableField(
            "Journal / publisher",
            "journal",
            ref.journal,
            "Journal or publisher"
          )}

          ${createEditableField(
            "Year",
            "year",
            ref.year,
            "Publication year"
          )}
        </div>

        ${createEditableField(
          "Institution",
          "institution",
          ref.institution,
          "Optional"
        )}

        ${createEditableField(
          "DOI / URL",
          "doi_url",
          ref.doi_url,
          "https://doi.org/..."
        )}
      </div>

      <div class="missing-note" data-missing></div>

      <div class="card-actions">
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

    updateCardStatus(card, ref);

    card.querySelectorAll("[data-field]").forEach(input => {
      input.addEventListener("input", () => {
        const field = input.dataset.field;
        ref[field] = input.value.trim();
        ref.manually_edited = true;
        updateCardStatus(card, ref);
      });
    });
  });

  resultsEl.querySelectorAll("[data-copy]").forEach(button => {
    button.addEventListener("click", async () => {
      const index = Number(button.dataset.copy);
      const ref = currentResults[index];

      const number = currentResults
        .slice(0, index + 1)
        .filter(item => !item.error).length;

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
  const dois = getDois();

  if (!dois.length) {
    statusEl.textContent = "Enter at least one DOI.";
    return;
  }

  if (dois.length > 50) {
    statusEl.textContent =
      "Please enter no more than 50 DOIs at a time.";
    return;
  }

  generateButton.disabled = true;
  generateButton.textContent = "Retrieving…";

  statusEl.textContent =
    `Retrieving ${dois.length} publication${dois.length === 1 ? "" : "s"} from OpenAlex…`;

  try {
    const response = await fetch("/api/references", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dois })
    });

    if (!response.ok) {
      throw new Error(`Request failed (${response.status})`);
    }

    const data = await response.json();

    currentResults = (data.results || []).map(ref =>
      ref.error ? ref : prepareReference(ref)
    );

    renderResults(currentResults);
    resultsSection.hidden = false;

    const failed = currentResults.filter(item => item.error).length;
    const valid = currentResults.length - failed;
    const incomplete = currentResults.filter(
      item => !item.error && getMissingFields(item).length > 0
    ).length;

    statusEl.textContent =
      `${valid} reference(s) retrieved` +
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
  const valid = currentResults.filter(item => !item.error);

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
