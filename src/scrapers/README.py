"""
Bridge: Call stealth_scraper from Node.js via subprocess.
Node calls: python src/scrapers/stealth_scraper.py <platform> <query> <limit>
Outputs JSON to stdout, logs to stderr.
"""
# This file documents the integration. The actual bridge is in stealth_scraper.py __main__.
# From TypeScript, call it like:
#   const { execSync } = require("child_process");
#   const raw = execSync(`python src/scrapers/stealth_scraper.py reddit "notion template" 15`);
#   const posts = JSON.parse(raw.toString());
