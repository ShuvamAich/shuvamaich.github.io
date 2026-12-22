# Professional Portfolio

For details on this professional portfolio, please see https://techfolios.github.io.

## Portfolio assistant

The assistant panel searches published portfolio pages. A Cloudflare Worker adds natural-language answers and project actions within the Workers Free plan.

See the [portfolio assistant technical guide](assistant/README.md) for the architecture, data pipeline, agent workflow, guardrails, troubleshooting, and improvement roadmap.

Build the site and generate the assistant indexes from the repository root.

```sh
bundle exec jekyll build
npm --prefix assistant ci
npm --prefix assistant run build
npm --prefix assistant run typecheck
npm --prefix assistant test
npx --prefix assistant playwright install chromium
npm --prefix assistant run test:browser
```

The build produces a public search catalog in `_site` and a sanitized Worker corpus in `assistant/generated`. The automated checks use scripted model responses. Live inference smoke tests need access to the configured Cloudflare account.

To enable public inference, configure the GitHub Actions repository variable `PORTFOLIO_ASSISTANT_API` with the Worker's HTTPS URL ending in `/api/assistant` and `CLOUDFLARE_ACCOUNT_ID` with the Cloudflare account ID. Add `CLOUDFLARE_API_TOKEN` as an Actions secret scoped to Worker deployment on that account. The Pages workflow builds and validates both artifacts before publishing, then deploys the Worker after Pages. An empty API variable enables static search mode.

The Worker's AI binding runs Gemma 4 26B and Llama Guard 3 8B. It accepts requests from the deployed site origin, with six requests per visitor IP per minute and 30 admitted model-backed turns per UTC day. Set the Worker variable `ASSISTANT_DISABLED` to `true` to pause inference while keeping portfolio search available.

The assistant reads education from the website résumé data. The optional Worker secret `PROFILE_BIRTH_DATE` accepts a date in `YYYY-MM-DD` format for answering age questions. The Worker calculates age in the Europe/Berlin time zone and returns only the age.

Career summaries combine the website résumé’s roles and dates with the reviewed CV work history in `assistant/content/cv-work.md`. When the linked CV changes, update the corresponding employer sections in that file. Keep employer headings aligned with the résumé data and keep each bullet limited to a public, source-backed achievement.
