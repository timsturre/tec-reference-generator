# TEC Reference Generator

A web app that turns DOI identifiers into copy-ready editorial source blocks using OpenAlex. The app can be run locally or deployed as a public web service.

## Output per publication

- Numbered source
- Publication title, linked to its DOI
- Institution: first institution listed for the last author in OpenAlex's authorship order
- First three authors, followed by `et al.` when there are more than three
- Journal and publication year

The output is designed for editorial transparency and reader traceability rather than as a complete academic reference style.

## Requirements

- Python 3.10 or newer
- An OpenAlex API key is recommended. A free key provides a higher API usage budget.
- Get a key: https://openalex.org/settings/api

## Run locally on Windows

Open Command Prompt in this folder and run:

```bat
py -m venv .venv
.venv\Scripts\activate
py -m pip install -r requirements.txt
copy .env.example .env
```

Open `.env` in Notepad and add your OpenAlex key and (optionally) contact email:

```env
OPENALEX_API_KEY=your_key_here
OPENALEX_MAILTO=your_email@example.com
```

Start the app:

```bat
py -m uvicorn main:app --reload
```

Open http://127.0.0.1:8000 in your browser. To stop the app, press `Ctrl+C` in Command Prompt.

## Deploy on Render

This repository includes a `render.yaml` Blueprint configuration.

1. Push the project to a GitHub repository. The repository can be private.
2. In Render, choose **New → Blueprint** and connect the repository.
3. Review the service configuration and deploy.
4. In the Render service's Environment settings, provide `OPENALEX_API_KEY` and `OPENALEX_MAILTO`.
5. Open the public `onrender.com` URL shown in the Render dashboard.

The service is intentionally public and has no login. Anyone with the URL can use it, including TEC editors. Keep the OpenAlex API key in Render's environment settings; never put it in frontend JavaScript or commit `.env` to Git.

The included Render configuration uses the Free plan. Free web services spin down after 15 minutes without inbound traffic and can take about a minute to wake up. A paid instance avoids this cold start.

## Notes and limitations

- Up to 50 DOI entries can be submitted at once.
- Enter one DOI per line. Bare DOIs and DOI URLs are accepted.
- The institution is a heuristic: the first institution OpenAlex lists for the last author. If OpenAlex has no matched institution, the raw affiliation string is used when available.
- This is not proof of where the research was physically conducted. The last-author convention is common in biomedical research but varies by field and paper.
- OpenAlex metadata may be incomplete or missing for some records.
- API usage is shared by everyone using this deployment and is subject to the configured OpenAlex account's limits.
