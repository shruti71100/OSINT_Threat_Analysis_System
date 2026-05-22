const express = require("express");
const router  = express.Router();
const NewsCollector      = require("../services/newsCollector");
const HuggingFaceAnalyzer = require("../services/huggingfaceAnalyzer");

let incidents    = [];
let latestReport = null;

const newsCollector = new NewsCollector(process.env.NEWS_API_KEY);
const hfAnalyzer    = new HuggingFaceAnalyzer(process.env.HUGGINGFACE_API_KEY);

const DEFAULT_SECURITY_KEYWORDS = [
  "cyber attack", "data breach", "ransomware", "hacking", "malware",
  "military", "defense", "warfare", "conflict", "troops",
  "natural disaster", "earthquake", "hurricane", "flood", "wildfire", "tsunami",
  "terrorist", "terrorism", "bombing", "shooting", "attack",
  "infrastructure failure", "power outage", "blackout",
  "security threat", "emergency", "crisis",
];

router.post("/collect", async (req, res) => {
  try {
    console.log("\n\n");
    console.log("╔" + "═".repeat(68) + "╗");
    console.log("║" + " ".repeat(20) + " FREE AI ANALYSIS STARTED" + " ".repeat(21) + "║");
    console.log("╚" + "═".repeat(68) + "╝\n");

    const { customPrompt } = req.body;
    const hasCustomPrompt  = !!(customPrompt && customPrompt.trim().length > 0);
    const keywords         = hasCustomPrompt
      ? [customPrompt.trim()]
      : DEFAULT_SECURITY_KEYWORDS;

    if (hasCustomPrompt) {
      console.log(` Custom prompt: "${customPrompt.trim()}" — using ONLY this query\n`);
    } else {
      console.log(` No custom prompt — running default security analysis\n`);
    }

    // ── PHASE 1: Collect ──────────────────────────────────────────────────
    console.log(" PHASE 1: NEWS COLLECTION");
    console.log("─".repeat(70));
    const articles          = await newsCollector.collectNews(keywords, 7);
    const processedArticles = newsCollector.processArticles(articles);

    if (processedArticles.length === 0) {
      return res.json({
        success: false,
        message: "No news articles found. Try again later or check your News API key.",
        incidentsCount: 0,
      });
    }

    // ── PHASE 2: Dedup then filter ────────────────────────────────────────
    // Deduplicate before sending to HuggingFace to save API calls
    const deduplicatedArticles = hfAnalyzer.deduplicateIncidents(processedArticles, 0.75);

    console.log(" PHASE 2: AI FILTERING (keyword pre-screen + HuggingFace)");
    console.log("─".repeat(70));

    // Take up to 30 articles into the filter (keyword pre-filter is fast/free)
    const relevantArticles = await hfAnalyzer.filterRelevantIncidents(
      deduplicatedArticles.slice(0, 30),
      hasCustomPrompt
    );

    if (relevantArticles.length === 0) {
      return res.json({
        success: true,
        message: "No relevant security incidents found in recent news.",
        incidentsCount: 0,
      });
    }

    // ── PHASE 3: Deep analysis ────────────────────────────────────────────
    console.log(" PHASE 3: DETAILED AI ANALYSIS");
    console.log("─".repeat(70));

    const analyzedIncidents = [];
    const toAnalyze         = relevantArticles.slice(0, 10);

    for (let i = 0; i < toAnalyze.length; i++) {
      console.log(`\n[${i + 1}/${toAnalyze.length}]`);
      const analyzed = await hfAnalyzer.analyzeIncident(toAnalyze[i]);
      if (analyzed) analyzedIncidents.push(analyzed);
    }

    // Final deduplication on fully analyzed set
    const finalIncidents = hfAnalyzer.deduplicateIncidents(analyzedIncidents, 0.8);

    // ── PHASE 4: Report ───────────────────────────────────────────────────
    if (finalIncidents.length > 0) {
      console.log(" PHASE 4: REPORT GENERATION");
      console.log("─".repeat(70));
      latestReport = await hfAnalyzer.generateIntelligenceReport(finalIncidents);
      incidents    = finalIncidents;
    }

    console.log("\n");
    console.log("╔" + "═".repeat(68) + "╗");
    console.log(
      "║" + " ".repeat(15) +
      ` ANALYSIS COMPLETE: ${finalIncidents.length} INCIDENTS` +
      " ".repeat(15) + "║"
    );
    console.log("╚" + "═".repeat(68) + "╝\n\n");

    res.json({
      success:          true,
      message:          `Successfully analyzed ${finalIncidents.length} security incidents using FREE Hugging Face AI`,
      incidentsCount:   finalIncidents.length,
      threatLevel:      latestReport?.threatLevel || "Unknown",
      aiProvider:       "Hugging Face (100% Free)",
      cost:             "$0.00",
      customPromptUsed: hasCustomPrompt ? customPrompt.trim() : null,
      timestamp:        new Date(),
    });
  } catch (error) {
    console.error("\n ERROR:", error.message, "\n");
    res.status(500).json({
      success: false,
      error:   error.message,
      hint:    "Check your API keys in the .env file!",
    });
  }
});

router.get("/", (req, res) => {
  res.json({
    success:     true,
    incidents:   incidents,
    count:       incidents.length,
    lastUpdated: incidents.length > 0 ? incidents[0].analysis?.analyzedAt : null,
  });
});

router.get("/report", (req, res) => {
  if (!latestReport) {
    return res.status(404).json({
      success: false,
      message: 'No report available yet. Click "Analyze Now" to generate!',
    });
  }
  res.json({
    success:   true,
    report:    latestReport,
    incidents: incidents,
  });
});

router.delete("/clear", (req, res) => {
  const previousCount = incidents.length;
  incidents    = [];
  latestReport = null;
  console.log(`  Cleared ${previousCount} incidents\n`);
  res.json({
    success:      true,
    message:      `Cleared ${previousCount} incidents`,
    clearedCount: previousCount,
  });
});

router.get("/status", (req, res) => {
  res.json({
    success:          true,
    status:           "operational",
    aiProvider:       "Hugging Face",
    cost:             "$0.00",
    incidentsStored:  incidents.length,
    reportAvailable:  latestReport !== null,
    uptime:           process.uptime(),
    timestamp:        new Date(),
  });
});

module.exports = router;