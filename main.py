
import os
import re
import json
import asyncio
import socket
import ipaddress
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit
from typing import Optional
from html.parser import HTMLParser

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

app = FastAPI(title="TEC Reference Generator", version="0.5.0")
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


class SourceRequest(BaseModel):
    sources: list[dict] = Field(min_length=1, max_length=50)


def normalize_doi(value: str) -> str:
    doi = value.strip()
    doi = re.sub(r"^(https?://)?(dx\.)?doi\.org/", "", doi, flags=re.I)
    doi = re.sub(r"^doi:\s*", "", doi, flags=re.I)
    return doi.strip().rstrip(".,;)")


def institution_for_last_author(authorships: list) -> Optional[str]:
    if not authorships:
        return None

    last_authorship = authorships[-1] or {}
    institutions = last_authorship.get("institutions") or []

    for institution in institutions:
        name = (institution or {}).get("display_name")
        if name:
            return name

    raw = last_authorship.get("raw_affiliation_strings") or []
    return raw[0] if raw else None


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
        authors = ", ".join(author_names)

    primary_location = work.get("primary_location") or {}
    source = primary_location.get("source") or {}

    doi_value = work.get("doi") or f"https://doi.org/{requested_doi}"
    if doi_value and not doi_value.startswith("http"):
        doi_value = f"https://doi.org/{doi_value}"

    return {
        "source_type": "doi",
        "requested_doi": requested_doi,
        "title": work.get("title") or "",
        "authors": authors,
        "journal": source.get("display_name") or "",
        "year": str(work.get("publication_year") or ""),
        "institution": institution_for_last_author(authorships) or "",
        "doi_url": doi_value,
        "source_url": doi_value,
        "error": None,
    }


async def fetch_doi(client: httpx.AsyncClient, raw_doi: str) -> dict:
    doi = normalize_doi(raw_doi)

    if not re.match(r"^10\.\d{4,9}/\S+$", doi, flags=re.I):
        return {
            "source_type": "doi",
            "source_url": raw_doi,
            "error": "This does not look like a valid DOI."
        }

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
            return {
                "source_type": "doi",
                "requested_doi": doi,
                "source_url": f"https://doi.org/{doi}",
                "error": "DOI not found in OpenAlex."
            }

        response.raise_for_status()
        return format_reference(response.json(), doi)

    except httpx.HTTPStatusError as exc:
        status = exc.response.status_code
        message = (
            "OpenAlex rate limit or usage budget reached."
            if status == 429
            else f"OpenAlex returned HTTP {status}."
        )
        return {
            "source_type": "doi",
            "requested_doi": doi,
            "source_url": f"https://doi.org/{doi}",
            "error": message
        }

    except (httpx.RequestError, ValueError):
        return {
            "source_type": "doi",
            "requested_doi": doi,
            "source_url": f"https://doi.org/{doi}",
            "error": "Could not retrieve this DOI from OpenAlex."
        }


class MetadataParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta = {}
        self.title = ""
        self.in_title = False
        self.jsonld = []
        self.in_jsonld = False
        self.current_script = ""

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)

        if tag == "meta":
            key = (
                attrs.get("property")
                or attrs.get("name")
                or attrs.get("itemprop")
            )
            content = attrs.get("content")

            if key and content:
                self.meta[key.lower()] = content.strip()

        elif tag == "title":
            self.in_title = True

        elif tag == "script":
            script_type = attrs.get("type", "").lower()
            self.in_jsonld = script_type == "application/ld+json"
            self.current_script = ""

    def handle_data(self, data):
        if self.in_title:
            self.title += data

        if self.in_jsonld:
            self.current_script += data

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

        elif tag == "script" and self.in_jsonld:
            self.jsonld.append(self.current_script)
            self.in_jsonld = False
            self.current_script = ""


def find_article_metadata(data):
    """Find article metadata in JSON-LD, including nested structures."""
    if isinstance(data, list):
        for item in data:
            result = find_article_metadata(item)
            if result:
                return result

    elif isinstance(data, dict):
        item_type = data.get("@type", "")
        types = item_type if isinstance(item_type, list) else [item_type]

        article_types = {
            "Article", "NewsArticle", "BlogPosting",
            "Report", "ScholarlyArticle", "WebPage"
        }

        if any(t in article_types for t in types):
            return data

        graph = data.get("@graph")
        if graph:
            result = find_article_metadata(graph)
            if result:
                return result

    return None


def as_text(value):
    if isinstance(value, str):
        return value.strip()

    if isinstance(value, dict):
        return (
            value.get("name")
            or value.get("headline")
            or ""
        ).strip()

    if isinstance(value, list):
        values = [as_text(item) for item in value]
        return ", ".join(item for item in values if item)

    return ""


def year_from_date(value):
    if not value:
        return ""

    match = re.search(r"\b(19|20)\d{2}\b", str(value))
    return match.group(0) if match else ""


def extract_web_metadata(html: str, url: str) -> dict:
    parser = MetadataParser()
    parser.feed(html)

    meta = parser.meta
    structured = {}

    for script in parser.jsonld:
        try:
            data = json.loads(script)
            structured = find_article_metadata(data) or {}
            if structured:
                break
        except (json.JSONDecodeError, TypeError):
            continue

    title = (
        as_text(structured.get("headline"))
        or as_text(structured.get("name"))
        or meta.get("og:title")
        or meta.get("twitter:title")
        or parser.title.strip()
    )

    author = (
        as_text(structured.get("author"))
        or meta.get("author")
        or meta.get("article:author")
    )

    publisher = (
        as_text(structured.get("publisher"))
        or meta.get("og:site_name")
        or meta.get("publisher")
    )

    date = (
        structured.get("datePublished")
        or structured.get("dateCreated")
        or meta.get("article:published_time")
        or meta.get("date")
        or meta.get("publishdate")
    )

    return {
        "source_type": "web",
        "title": title,
        "authors": author,
        "journal": publisher,
        "year": year_from_date(date),
        "institution": "",
        "source_url": url,
        "doi_url": "",
        "error": None,
    }


def validate_public_url(url: str):
    """Reject non-HTTP URLs and hosts resolving to private or reserved IPs."""
    parsed = urlsplit(url)

    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only HTTP and HTTPS URLs are supported.")

    if not parsed.hostname:
        raise ValueError("Invalid URL.")

    if parsed.username or parsed.password:
        raise ValueError("URLs containing login credentials are not supported.")

    try:
        addresses = socket.getaddrinfo(
            parsed.hostname,
            parsed.port or (443 if parsed.scheme == "https" else 80),
            type=socket.SOCK_STREAM
        )
    except socket.gaierror:
        raise ValueError("The website could not be reached.")

    for address in addresses:
        ip = ipaddress.ip_address(address[4][0])
        if not ip.is_global:
            raise ValueError("This URL does not point to a public website.")


async def fetch_web_page(client: httpx.AsyncClient, url: str):
    current_url = url

    for _ in range(5):
        validate_public_url(current_url)

        async with client.stream(
            "GET",
            current_url,
            follow_redirects=False,
            headers={"User-Agent": "TEC-Reference-Generator/0.5"}
        ) as response:

            if response.status_code in (301, 302, 303, 307, 308):
                location = response.headers.get("location")
                if not location:
                    raise ValueError("Website returned an invalid redirect.")
                current_url = urljoin(current_url, location)
                continue

            response.raise_for_status()

            content_type = response.headers.get("content-type", "").lower()
            if "text/html" not in content_type and "application/xhtml+xml" not in content_type:
                raise ValueError("The URL does not point to an HTML webpage.")

            chunks = []
            size = 0

            async for chunk in response.aiter_bytes():
                size += len(chunk)
                if size > 2_000_000:
                    raise ValueError("The webpage is too large to process.")
                chunks.append(chunk)

            encoding = response.encoding or "utf-8"
            html = b"".join(chunks).decode(encoding, errors="replace")

            return html, str(response.url)

    raise ValueError("Too many redirects.")


async def fetch_web_reference(client: httpx.AsyncClient, url: str) -> dict:
    try:
        html, final_url = await fetch_web_page(client, url)
        result = extract_web_metadata(html, final_url)

        if not result["title"]:
            result["error"] = "Webpage retrieved, but no title metadata was found."

        return result

    except ValueError as exc:
        return {
            "source_type": "web",
            "title": "",
            "authors": "",
            "journal": "",
            "year": "",
            "institution": "",
            "source_url": url,
            "doi_url": "",
            "error": str(exc)
        }

    except (httpx.HTTPError, UnicodeError):
        return {
            "source_type": "web",
            "title": "",
            "authors": "",
            "journal": "",
            "year": "",
            "institution": "",
            "source_url": url,
            "doi_url": "",
            "error": "Could not retrieve metadata from this webpage."
        }


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")


@app.post("/api/sources")
async def get_sources(payload: SourceRequest):
    timeout = httpx.Timeout(25.0, connect=10.0)
    limits = httpx.Limits(
        max_connections=8,
        max_keepalive_connections=4
    )

    async with httpx.AsyncClient(
        timeout=timeout,
        limits=limits,
        follow_redirects=False
    ) as client:

        tasks = []

        for source in payload.sources:
            source_type = source.get("type")
            value = str(source.get("value", "")).strip()

            if source_type == "doi":
                tasks.append(fetch_doi(client, value))
            elif source_type == "web":
                tasks.append(fetch_web_reference(client, value))
            else:
                tasks.append(asyncio.sleep(
                    0,
                    result={
                        "source_type": "unknown",
                        "source_url": value,
                        "error": "Unsupported source type."
                    }
                ))

        results = await asyncio.gather(*tasks)

    return {"results": results}


@app.post("/api/references")
async def get_references(payload: SourceRequest):
    # Backwards compatibility with the previous DOI endpoint.
    return await get_sources(
        SourceRequest(
            sources=[
                {"type": "doi", "value": item.get("value", "")}
                for item in payload.sources
            ]
        )
    )


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "openalex_api_key_configured": bool(OPENALEX_API_KEY)
    }
