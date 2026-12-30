console.log("TEC REFERENCE GENERATOR - VERSION TEST 0.4");
const textarea = document.getElementById("dois");
const count = document.getElementById("input-count");
const statusEl = document.getElementById("status");
const generateButton = document.getElementById("generate");
const resultsSection = document.getElementById("results-section");
const resultsEl = document.getElementById("results");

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
  const doiPattern = /10\.\d{4,9}\/[^\s<>"']+/gi;
  const matches = textarea.value.match(doiPattern) || [];

  const uniqueDois = new Map();

  matches.forEach(match => {
    let doi = match.trim();

    // Remove trailing punctuation
    doi = doi.replace(/[.,;:!?]+$/, "");

    // Remove unmatched closing brackets from Markdown links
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
  <p style="margin:0 0 12px 0; line-height:1.45;">
    <span style="color:#999999;">${String(number).padStart(2, "0")}.</span>
    ${linkedTitle}<br>
    ${institution ? `${institution}<br>` : ""}
    ${authors ? `<em>${authors}</em>` : ""}
  </p>
`;
}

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

function renderResults(items) {
  resultsEl.innerHTML = "";
  let sourceNumber = 0;

  items.forEach((ref, index) => {
    const card = document.createElement("article");
    card.className = `reference-card${ref.error ? " error" : ""}`;

    if (ref.error) {
      card.innerHTML = `
        <strong>${escapeHtml(ref.requested_doi || "DOI")}</strong>
        ${escapeHtml(ref.error)}
      `;
    } else {
      sourceNumber++;
      const number = String(sourceNumber).padStart(2, "0");
      const authorDetails = [
        ref.authors,
        [ref.journal, ref.year].filter(Boolean).join(", ")
      ].filter(Boolean).join(" · ");

      const title = escapeHtml(ref.title);
      const doi = escapeHtml(trackedDoiUrl(ref));
      const linkedTitle = ref.doi_url
        ? `<a href="${doi}" target="_blank" rel="noopener">${title}</a>`
        : title;

      card.innerHTML = `
        <div class="ref-number">${number}</div>
        <h3 class="ref-title">${linkedTitle}</h3>
        <div class="ref-institution">${escapeHtml(ref.institution)}</div>
        <div class="ref-authors">${escapeHtml(authorDetails)}</div>
        <div class="card-actions">
          <button class="button secondary small-button" data-copy="${index}" type="button">
            Copy reference
          </button>
        </div>
      `;
    }
    resultsEl.appendChild(card);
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
        statusEl.textContent = `Could not copy reference: ${error.message}`;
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
    statusEl.textContent = "Please enter no more than 50 DOIs at a time.";
    return;
  }

  generateButton.disabled = true;
  generateButton.textContent = "Retrieving…";
  statusEl.textContent = `Retrieving ${dois.length} publication${dois.length === 1 ? "" : "s"} from OpenAlex…`;

  try {
    const response = await fetch("/api/references", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dois })
    });
    if (!response.ok) throw new Error(`Request failed (${response.status})`);

    const data = await response.json();
    currentResults = data.results || [];
    renderResults(currentResults);
    resultsSection.hidden = false;

    const failed = currentResults.filter(item => item.error).length;
    statusEl.textContent =
      `${currentResults.length - failed} reference(s) retrieved` +
      `${failed ? ` · ${failed} issue(s)` : ""}.`;

    resultsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    statusEl.textContent = `Could not generate references: ${error.message}`;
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
    statusEl.textContent = `Could not copy references: ${error.message}`;
  }

  setTimeout(() => {
    button.textContent = "Copy all";
  }, 1300);
});

updateCount();
