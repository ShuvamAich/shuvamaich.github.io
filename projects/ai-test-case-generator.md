---
layout: project
type: project
image: img/project9.png
title: "AI Test Case Generator"
sort_date: 2026-12-23
display_date: 12-2026 to ongoing
published: true
labels:
  - QA Engineering
  - Python
  - LangGraph
  - ChromaDB
summary: "A proof of concept that turns feature tickets into structured manual test cases, using code context when implementation details matter."
---

{% assign architecture_banner = '/img/banner-ai-test-case-generator.png' | relative_url %}
<figure class="mt-3 mb-4">
  <a href="{{ architecture_banner }}" aria-label="View the full-size architecture diagram">
    <img class="img-fluid rounded border w-100" src="{{ architecture_banner }}" width="3200" height="1068" alt="LangGraph routes a feature ticket through requirements analysis. Code-dependent tickets go through codebase analysis, while behavior-only tickets go straight to test generation. ChromaDB and a language model support the agents. The generator produces structured manual tests and can post them as a ticket comment.">
  </a>
</figure>

A feature ticket gives a QA engineer a starting point. The engineer still has to turn its acceptance criteria into steps someone else can follow, decide which boundaries to test, and check implementation details when they affect the expected result. This prototype drafts that first set of manual tests for review.

## From ticket to test cases

1. **Extract requirements.** A language model structures the feature ticket and identifies its acceptance criteria. The workflow retrieves relevant terminology and architecture notes from ChromaDB.
2. **Look up implementation details when they matter.** LangGraph routes tickets involving APIs, data, or backend logic through a code search and summarization step. Tickets that describe observable behavior can go straight to test generation.
3. **Draft the tests.** The generator combines the requirements, any code context, and retrieved test patterns. It returns structured cases with objectives, preconditions, steps, expected results, and priorities.

The workflow can process a single ticket or poll an issue tracker. It can post the draft back to the source ticket as a comment so a tester can review it alongside the requirements.

## Example response

This example follows the generator’s JSON format using a fictional ticket. The acceptance criterion is that standard shipping is free when the merchandise subtotal is at least $50 before tax.

```json
{
  "test_cases": [
    {
      "title": "Verify free standard shipping at the $50 threshold",
      "objective": "Check that a cart at the minimum eligible subtotal qualifies for free shipping.",
      "preconditions": [
        "The cart is empty and the test address has a standard shipping rate of $5.99."
      ],
      "steps": [
        "Add eligible items with a merchandise subtotal of $50.00 before tax.",
        "Open checkout and select standard shipping for the test address.",
        "Check the shipping line in the order summary."
      ],
      "expected_result": "The standard shipping charge is $0.00.",
      "priority": "High",
      "category": "Edge Case"
    },
    {
      "title": "Verify the standard shipping charge just below $50",
      "objective": "Check that a subtotal one cent below the threshold does not qualify for free shipping.",
      "preconditions": [
        "The cart is empty and the test address has a standard shipping rate of $5.99."
      ],
      "steps": [
        "Add eligible items with a merchandise subtotal of $49.99 before tax.",
        "Open checkout and select standard shipping for the test address.",
        "Check the shipping line in the order summary."
      ],
      "expected_result": "The standard shipping charge is $5.99.",
      "priority": "High",
      "category": "Edge Case"
    }
  ]
}
```

[View the project README on GitHub](https://github.com/ShuvamAich/qa-agent-poc/blob/main/README.md)
