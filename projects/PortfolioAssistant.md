---
layout: project
type: project
image: img/project8.png
title: "Portfolio AI Assistant"
sort_date: 2026-12-23
display_date: 12-2026 to Ongoing
published: true
labels:
  - Agentic AI
  - Retrieval-Augmented Generation
  - TypeScript
  - Cloudflare Workers
summary: "An AI guide that searches my portfolio and CV, compares evidence across sources, and answers with citations and click-to-open project links."
---

{% assign architecture_banner = '/img/bannerPortfolioAssistant.png' | relative_url %}
<figure class="mt-3 mb-4">
  <a href="{{ architecture_banner }}" aria-label="View the full-size architecture diagram">
    <img class="img-fluid rounded border w-100" src="{{ architecture_banner }}" width="3252" height="672" alt="Portfolio sources feed a Jekyll build that publishes the browser catalog and bundles evidence for a Cloudflare Worker. The Worker uses Gemma 4, Llama Guard, and a daily turn counter.">
  </a>
</figure>

I built the portfolio assistant to help recruiters and technical reviewers find specific examples of my work. Visitors can ask what I did at an employer, compare that work with a public project, or ask to open the relevant page. The assistant looks up the evidence, organizes its answer into short sections, and links to the sources.

Open **Ask my portfolio** and try “How does the Bruno project relate to Shuvam’s work at Mercedes-Benz?”

## Architecture

The Jekyll site runs on GitHub Pages. Its browser panel loads a small public catalog for direct profile answers and fallback search. A TypeScript Cloudflare Worker handles model-backed questions, runs the retrieval tools, and verifies structured replies. On Workers AI, **Gemma 4 26B** plans the search, drafts the answer, and reviews it in a separate call. **Llama Guard 3 8B** screens the input and proposed output.

The build produces the browser catalog and a fuller corpus for the Worker from the same sources. Both carry a version fingerprint. This lets the Worker detect when its data and the visitor’s catalog come from different releases.

## Data and retrieval

- **Website résumé and bio** provide structured education, skills, roles, dates, and the published total years of experience.
- **CV work experience** is curated in Markdown from the public PDF and joined to the website timeline by employer. This preserves the CV’s specific achievements and keeps citations tied to the right source.
- **Project and certificate pages** are indexed by title, labels, summary, and readable sections from the published write-ups.

This is **lexical retrieval-augmented generation (RAG) with structured lookups**. MiniSearch finds relevant projects and certificates using keywords and fuzzy matching. Tools such as `get_experience` and `get_education` read structured records. The Worker passes the selected passages and their evidence IDs to Gemma to generate a cited answer.

I chose lexical search because project names, employer names, and tools such as Bruno and Playwright provide strong search terms in a small corpus. A direct lookup handles common factual questions such as where I studied. Comparisons across sources use the agent’s retrieval and synthesis workflow.

## How the agent works

1. **Plan.** After screening the question, Gemma classifies it and proposes a small set of tool calls.
2. **Search and refine.** The Worker runs the allowed tools and returns their results. Gemma can try a different query if a search comes up empty or request a project’s details after reading its summary. The turn has a four-tool budget.
3. **Draft and verify.** Gemma writes structured answer blocks. The Worker resolves citations against retrieved passages and checks numerical claims. A separate review checks whether the evidence supports the answer and belongs to the right employer or project.
4. **Present.** The browser renders the answer with source links. When the visitor requests a project page, it shows a button for the verified destination. Navigation happens when the visitor clicks.

For the Bruno example, my CV documents REST API checks I built at Mercedes-Benz during a backend migration. The public write-up describes request chaining, response validation, and Jenkins integration in the Bruno project. The assistant can explain the shared REST API testing practice and attribute Jenkins integration to the project write-up. [CV](../resume.html#download-cv) · [Bruno project](Bruno.html)

## Guardrails

- **Portfolio scope.** The assistant focuses on published work, skills, education, and certificates. It redirects unrelated requests such as generic coding help.
- **Controlled tools and output.** The Worker validates calls against an allowlist, treats retrieved text as untrusted data, checks citations, and resolves project links from known IDs. The browser renders model text as text and validates links against the site catalog.
- **Privacy and availability.** The corpus uses selected public facts and excludes configured contact details. Request limits and a shared daily budget bound inference usage. The browser can still offer matching portfolio pages during an outage or when the budget is exhausted.

## What changed during testing

- **Unreliable factual answers.** Questions about qualifications or years of experience sometimes failed in the model flow. I added direct, cited answers that use the published fields for recognized questions.
- **Mismatched releases.** A site update triggered a refresh message when the browser catalog and Worker corpus came from different builds. I synchronized the deployments and used the version check to detect future mismatches.
- **Incomplete or overstated comparisons.** Answers sometimes missed the second source or credited a project feature to an employer. I exposed tool results so the model could refine its search and added attribution checks during review.
- **Inference timeouts.** Model-backed requests sometimes reached the deadline. I tested a switch to Gemma 4 26B, constrained the model’s JSON response shape, and validated it in the Worker.

## Evaluation and next steps

The Playwright suite passed **8 of 8 checks** across desktop and mobile. These exercise direct answers, click-to-open navigation, search fallback, and safe rendering with scripted API replies. A separate six-question evaluation with the real model passed **4 of 6 cases**, including a CV-to-project comparison, a check for planned versus completed work, an unpublished-metric question, and a mixed-scope request.

Two failures set the next priorities. “Could I see the Bruno project page?” missed the accepted navigation wording, and a comparison with an undocumented iOS project omitted an available answer about Bruno. Expanding repeatable model evaluations will help measure improvements in navigation, partial answers, and retrieval before each release.

[Read the technical documentation and source code](https://github.com/ShuvamAich/shuvamaich.github.io/tree/main/assistant)
