
const textarea = document.getElementById("dois");
const count = document.getElementById("input-count");
const statusEl = document.getElementById("status");
const generateButton = document.getElementById("generate");
const resultsSection = document.getElementById("results-section");
const resultsEl = document.getElementById("results");
const previewEl = document.getElementById("substack-preview");

let currentResults = [];

function normalizeDoi(input) {
  let doi = input.trim();
  doi = doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  doi = doi.replace(/^(?:dx\.)?doi\.org\//i, "");
  doi = doi.replace(/[.,;!?]+$/, "");
  return doi.trim();
}

function trackedDoiUrl(ref) {
  if (!ref.doi_url) return "";

  const url = new URL(ref.doi_url);
  url.searchParams.set("utm_source", "erlenmeyercollective.com");

  return url.toString();
}

function getDois() {
  return textarea.value
    .split(/\r?\n/)
    .map(normalizeDoi)
    .filter(Boolean);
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

// Plain-text version for Substack clipboard fallback
function plainText(ref, number = 1) {
  const authorDetails = [
    ref.authors,
    [ref.journal, ref.year].filter(Boolean).join(", ")
  ].filter(Boolean).join(" · ");

  const lines = [
    `${String(number).padStart(2, "0")}. ${ref.title}`,
    ref.institution,
    authorDetails
  ];

  const trackedUrl = trackedDoiUrl(ref);
if (trackedUrl) lines.push(`DOI: ${trackedUrl}`);

  return lines.filter(Boolean).join("\n");
}

// Rich HTML version for Substack clipboard
function htmlText(ref, number = 1) {
  const authorDetails = [
    ref.authors,
    [ref.journal, ref.year].filter(Boolean).join(", ")
  ].filter(Boolean).join(" · ");

  const title = escapeHtml(ref.title);
  const institution = escapeHtml(ref.institution);
  const authors = escapeHtml(authorDetails);
  const doi = escapeHtml(trackedDoiUrl(ref));

  const linkedTitle = ref.doi_url
    ? `<a href="${doi}" style="color:inherit;text-decoration:none;"><strong>${title}</strong></a>`
    : `<strong>${title}</strong>`;

  return `
    <p style="margin:0 0 8px 0;">
      <span style="color:#999999;">${String(number).padStart(2, "0")}.</span>
      ${linkedTitle}
    </p>
    ${institution ? `<p style="margin:0 0 4px 0;">${institution}</p>` : ""}
    ${authors ? `<p style="margin:0 0 6px 0;"><em>${authors}</em></p>` : ""}
  `;
}

// Copy references as both rich HTML and plain text
async function copyRichText(refs, startNumber = 1) {
  const plain = refs
    .map((ref, index) => plainText(ref, startNumber + index))
    .join("\n\n");

  const html = refs
    .map((ref, index) => htmlText(ref, startNumber + index))
    .join('<hr style="border:0;border-top:1px solid #dddddd;margin:16px 0;">');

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

// Generate the plain-text preview
function updateSubstackPreview() {
  const valid = currentResults.filter(item => !item.error);

  previewEl.textContent = valid
    .map((ref, index) => plainText(ref, index + 1))
    .join("\n\n");
}

// Render source cards
function renderResults(items) {
  resultsEl.innerHTML = "";
  let sourceNumber = 0;

  items.forEach((ref, index) => {
    const card = document.createElement("article");
    card.className = `reference-card${ref.error ? " error" : ""}`;

    if (ref.error) {
      card.innerHTML = `
        <strong>${escapeHtml(ref.requested_doi || "DOI")}</strong>
        <p>${escapeHtml(ref.error)}</p>
      `;
    } else {
      sourceNumber++;

      const number = String(sourceNumber).padStart(2, "0");

      const title = escapeHtml(ref.title);
      const doi = escapeHtml(trackedDoiUrl(ref));

      const linkedTitle = ref.doi_url
        ? `<a href="${doi}" target="_blank" rel="noopener">${title}</a>`
        : title;

      const authorDetails = [
        ref.authors,
        [ref.journal, ref.year].filter(Boolean).join(", ")
      ].filter(Boolean).join(" · ");

      const oaStatus = escapeHtml(ref.oa_status || "");

      card.innerHTML = `
        <div class="card-topline">
          <span class="source-type">Research publication</span>
          <span class="ref-number">${number}</span>
        </div>

        <h3 class="ref-title">${linkedTitle}</h3>

        <div class="ref-authors">
          ${escapeHtml(authorDetails)}
        </div>

        <div class="ref-institution">
          ${escapeHtml(ref.institution)}
        </div>

        <div class="card-bottom">
          <div class="card-metadata">
            ${ref.doi_url
              ? `<a class="doi-link" href="${doi}" target="_blank" rel="noopener">View DOI</a>`
              : ""}
            ${oaStatus
              ? `<span class="oa-status">${oaStatus}</span>`
              : ""}
          </div>

          <button
            class="button secondary small-button"
            data-copy="${index}"
            type="button">
            Copy reference
          </button>
        </div>
      `;
    }

    resultsEl.appendChild(card);
  });

  // Individual copy buttons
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
        statusEl.textContent = `Could not copy reference: ${error.message}`;
      }

      setTimeout(() => {
        button.textContent = "Copy reference";
      }, 1300);
    });
  });
}

// Generate references
generateButton.addEventListener("click", async () => {
  const dois = getDois();

  if (!dois.length) {
    statusEl.textContent = "Enter at least one DOI.";
    return;
  }

  if (dois.length > 50) {
    statusEl.textContent = "Please enter no more than 50 DOIs at a time.";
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

    currentResults = data.results || [];

    renderResults(currentResults);
    updateSubstackPreview();

    resultsSection.hidden = false;

    const failed = currentResults.filter(item => item.error).length;

    statusEl.textContent =
      `${currentResults.length - failed} reference(s) retrieved` +
      `${failed ? ` · ${failed} issue(s)` : ""}.`;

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

// Copy all references for Substack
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
    button.textContent = "Copy all references";
  }, 1300);
});

updateCount();
