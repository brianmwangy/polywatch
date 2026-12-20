Analyst runs published by the GitHub Actions job `.github/workflows/insights.yml`
(twice a day). The hosted site reads `latest.json` and `runs/*.json` from here.
Local runs go to `data/insights/` instead and are never committed.
