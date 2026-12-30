import os
import re
import asyncio
from pathlib import Path
from urllib.parse import quote
from typing import Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

load_dotenv(BASE_DIR / ".env")

OPENALEX_BASE = "https://api.openalex.org"
OPENALEX_API_KEY = os.getenv("OPENALEX_API_KEY", "").strip()
MAILTO = os.getenv("OPENALEX_MAILTO", "").strip()

app = FastAPI(title="TEC Reference Generator", version="0.2.0")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class ReferenceRequest(BaseModel):
    dois: list[str] = Field(min_length=1, max_length=50)


def normalize_doi(value: str) -> str:
    doi = value.strip()
    doi = re.sub(r"^(https?://)?(dx\.)?doi\.org/", "", doi, flags=re.I)
    doi = re.sub(r"^doi:\s*", "", doi, flags=re.I)
    return doi.strip().rstrip(".,;)")


def institution_for_last_author(authorships: list) -> Optional[str]:
    """Use the first listed institution for the final author in OpenAlex's authorship order."""
    if not authorships:
        return None
    last_authorship = authorships[-1] or {}
    institutions = last_authorship.get("institutions") or []
    for institution in institutions:
        name = (institution or {}).get("display_name")
        if name:
            return name
    raw_affiliations = last_authorship.get("raw_affiliation_strings") or []
    return raw_affiliations[0] if raw_affiliations else None


def format_reference(work: dict, requested_doi: str) -> dict:
    authorships = work.get("authorships") or []
    author_names = []
    for authorship in authorships:
        author = (authorship or {}).get("author") or {}
        name = author.get("display_name")
        if name:
            author_names.append(name)

    if len(author_names) > 3:
        authors = ", ".join(author_names[:3]) + ", et al."
    else:
        authors = ", ".join(author_names) if author_names else "Authors not available"

    primary_location = work.get("primary_location") or {}
    source = primary_location.get("source") or {}
    journal = source.get("display_name") or "Journal not available"

    doi_value = work.get("doi") or f"https://doi.org/{requested_doi}"
    if doi_value and not doi_value.startswith("http"):
        doi_value = f"https://doi.org/{doi_value}"
    doi_url = doi_value or f"https://doi.org/{requested_doi}"

    oa = work.get("open_access") or {}
    is_oa = oa.get("is_oa")
    oa_status = "Open Access" if is_oa is True else "Closed Access" if is_oa is False else "OA status unavailable"

    return {
        "requested_doi": requested_doi,
        "title": work.get("title") or "Title not available",
        "institution": institution_for_last_author(authorships) or "Institution not available",
        "journal": journal,
        "year": work.get("publication_year") or "Year not available",
        "citation_count": work.get("cited_by_count", 0),
        "authors": authors,
        "oa_status": oa_status,
        "doi_url": doi_url,
        "openalex_url": work.get("id"),
        "error": None,
    }


async def fetch_one(client: httpx.AsyncClient, raw_doi: str) -> dict:
    doi = normalize_doi(raw_doi)
    if not doi or not re.match(r"^10\.\d{4,9}/\S+$", doi, flags=re.I):
        return {"requested_doi": raw_doi, "error": "This does not look like a valid DOI."}

    encoded_doi = quote(doi, safe="/")
    url = f"{OPENALEX_BASE}/works/https://doi.org/{encoded_doi}"
    params = {}
    if OPENALEX_API_KEY:
        params["api_key"] = OPENALEX_API_KEY
    if MAILTO:
        params["mailto"] = MAILTO

    try:
        response = await client.get(url, params=params)
        if response.status_code == 404:
            return {"requested_doi": doi, "error": "DOI not found in OpenAlex."}
        response.raise_for_status()
        return format_reference(response.json(), doi)
    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        if status == 429:
            message = "OpenAlex rate limit or usage budget reached. Try again later."
        else:
            message = f"OpenAlex returned HTTP {status}."
        return {"requested_doi": doi, "error": message}
    except (httpx.RequestError, ValueError):
        return {"requested_doi": doi, "error": "Could not retrieve this DOI from OpenAlex."}


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.post("/api/references")
async def get_references(payload: ReferenceRequest):
    cleaned = [item for item in payload.dois if item and item.strip()]
    if not cleaned:
        return {"results": []}
    timeout = httpx.Timeout(25.0, connect=10.0)
    limits = httpx.Limits(max_connections=8, max_keepalive_connections=4)
    async with httpx.AsyncClient(timeout=timeout, limits=limits, follow_redirects=True) as client:
        results = await asyncio.gather(*(fetch_one(client, doi) for doi in cleaned))
    return {"results": results}


@app.get("/api/health")
async def health():
    return {"status": "ok", "openalex_api_key_configured": bool(OPENALEX_API_KEY)}
