const { HfInference } = require("@huggingface/inference");

class HuggingFaceAnalyzer {
  constructor(apiKey) {
    this.hf = new HfInference(apiKey);

    this.models = {
      classification: "facebook/bart-large-mnli",
      summarization:  "facebook/bart-large-cnn",
      sentiment:      "distilbert-base-uncased-finetuned-sst-2-english",
      ner:            "dslim/bert-base-NER",
    };

    
    this.SECURITY_KEYWORDS = {
      
      high: [
        "ransomware", "cyberattack", "cyber attack", "data breach",
        "malware", "phishing", "ddos", "zero-day", "zero day",
        "exploit", "vulnerability", "hacked", "hacking", "intrusion",
        "terrorism", "terrorist", "bombing", "suicide bomb",
        "mass shooting", "hostage", "airstrike", "air strike",
        "military offensive", "missile strike", "nuclear threat",
        "biological weapon", "chemical weapon", "bioterror",
        "earthquake", "tsunami", "hurricane", "typhoon",
        "wildfire", "flood disaster", "volcano eruption",
        "power grid", "infrastructure attack", "pipeline attack",
        "sextortion", "blackmail cyber", "cyber blackmail",
        "arrested hacker", "cybercrime gang",
      ],
      
      medium: [
        "security breach", "security threat", "security incident",
        "cyber", "hacker", "hack", "stolen data", "leaked data",
        "malicious", "spyware", "botnet", "trojan", "worm virus",
        "war", "conflict", "troops", "military", "defense",
        "attack", "explosion", "shooting", "gunfire", "hostilities",
        "disaster", "emergency", "crisis", "evacuation",
        "blackout", "power outage", "infrastructure failure",
        "arrested", "gang", "criminal", "fraud", "scam",
        "kidnap", "abduct", "extremist", "insurgent",
      ],
      
      low: [
        "police", "investigation", "suspect", "charged", "indicted",
        "warning", "alert", "threat", "risk", "danger",
        "victim", "casualties", "injured", "killed", "death",
        "government", "agency", "federal", "national security",
        "surveillance", "intelligence", "espionage",
      ],
    };

    
    this.NOISE_PATTERNS = [
      /travel\s+(tip|guide|snapshot|gallery|deal)/i,
      /best\s+(restaurant|hotel|flight|destination|beach|resort)/i,
      /iReporter\s+photos/i,
      /CNN\s+Travel/i,
      /TNTTravel/i,
      /recipe\s+of\s+the\s+week/i,
      /fashion\s+week/i,
      /celebrity\s+(wedding|divorce|baby|pregnant)/i,
      /box\s+office/i,
      /movie\s+review/i,
      /sports\s+score/i,
      /stock\s+market\s+gains/i,
      /real\s+estate\s+tip/i,
      /wellness\s+tip/i,
      /horoscope/i,
    ];

    
    this.KEYWORD_THRESHOLD        = 3;   
    this.KEYWORD_THRESHOLD_CUSTOM = 2;   
  }

  
  scoreArticleRelevance(article) {
    const text = `${article.title} ${article.description} ${article.content || ""}`.toLowerCase();

    // Hard reject noise first
    const fullOriginal = `${article.title} ${article.description} ${article.content || ""}`;
    for (const pattern of this.NOISE_PATTERNS) {
      if (pattern.test(fullOriginal)) {
        return { score: 0, reason: "noise pattern matched" };
      }
    }

    let score = 0;
    const matched = [];

    for (const kw of this.SECURITY_KEYWORDS.high) {
      if (text.includes(kw.toLowerCase())) { score += 3; matched.push(kw); }
    }
    for (const kw of this.SECURITY_KEYWORDS.medium) {
      if (text.includes(kw.toLowerCase())) { score += 2; matched.push(kw); }
    }
    for (const kw of this.SECURITY_KEYWORDS.low) {
      if (text.includes(kw.toLowerCase())) { score += 1; matched.push(kw); }
    }

    return { score, matched: [...new Set(matched)] };
  }

  
  calculateSimilarity(str1, str2) {
    const s1 = str1.toLowerCase();
    const s2 = str2.toLowerCase();
    if (s1.includes(s2) || s2.includes(s1)) return 0.9;
    const words1 = new Set(s1.split(/\s+/));
    const words2 = new Set(s2.split(/\s+/));
    let matches = 0;
    words1.forEach((w) => { if (words2.has(w) && w.length > 3) matches++; });
    const maxWords = Math.max(words1.size, words2.size);
    return maxWords > 0 ? matches / maxWords : 0;
  }

  deduplicateIncidents(incidents, similarityThreshold = 0.7) {
    const unique = [];
    for (const incident of incidents) {
      let isDuplicate = false;
      for (const existing of unique) {
        const similarity = this.calculateSimilarity(
          incident.title || "",
          existing.title || ""
        );
        if (similarity > similarityThreshold) {
          isDuplicate = true;
          if ((incident.content || "").length > (existing.content || "").length) {
            const idx = unique.indexOf(existing);
            unique[idx] = incident;
          }
          break;
        }
      }
      if (!isDuplicate) unique.push(incident);
    }
    console.log(`\n Deduplication: ${incidents.length} → ${unique.length} unique incidents\n`);
    return unique;
  }

  
  keywordPreFilter(articles, isCustomPrompt = false) {
    console.log("STEP 1a: Keyword pre-filter (fast scan)...\n");
    const threshold = isCustomPrompt
      ? this.KEYWORD_THRESHOLD_CUSTOM
      : this.KEYWORD_THRESHOLD;

    const passed = [];
    for (const article of articles) {
      const { score, matched, reason } = this.scoreArticleRelevance(article);
      if (score >= threshold) {
        article._keywordScore   = score;
        article._keywordMatched = matched;
        passed.push(article);
        console.log(`  ✓ PASS (score ${score}) | ${article.title.substring(0, 60)}`);
        console.log(`    matched: ${(matched || []).slice(0, 5).join(", ")}\n`);
      } else {
        console.log(`  ✗ SKIP (score ${score}${reason ? ", " + reason : ""}) | ${article.title.substring(0, 60)}\n`);
      }
    }
    console.log(`\n Keyword pre-filter: ${articles.length} → ${passed.length} passed\n`);
    return passed;
  }

  
  async filterRelevantIncidents(articles, isCustomPrompt = false) {
    // Step 1: keyword pre-filter — eliminates obvious non-security content
    const preFiltered = this.keywordPreFilter(articles, isCustomPrompt);

    if (preFiltered.length === 0) {
      console.log(" No articles passed keyword pre-filter.\n");
      return [];
    }

    console.log("STEP 1b: HuggingFace zero-shot validation...\n");

    const securityCategories = [
      "cyber attack or data breach",
      "military conflict or defense incident",
      "natural disaster or emergency",
      "terrorism or security threat",
      "public safety incident",
      "critical infrastructure failure",
    ];

    
    const HF_THRESHOLD = isCustomPrompt ? 0.25 : 0.28;

    const relevantArticles = [];
    let processed = 0;

    for (const article of preFiltered) {
      try {
        processed++;
        console.log(
          `[${processed}/${preFiltered.length}] HF check: ${article.title.substring(0, 60)}...`
        );

        const text = `${article.title}. ${article.description}`.substring(0, 500);

        const result = await this.hf.zeroShotClassification({
          model: this.models.classification,
          inputs: text,
          parameters: { candidate_labels: securityCategories },
        });

        let maxScore = 0;
        if (Array.isArray(result.scores)) {
          maxScore = Math.max(...result.scores);
        } else if (result.score !== undefined) {
          maxScore = result.score;
        } else if (Array.isArray(result) && result.length > 0) {
          maxScore = result[0].score;
        }

        if (maxScore > HF_THRESHOLD) {
          article.relevanceScore   = maxScore;
          relevantArticles.push(article);
          console.log(`    ✓ CONFIRMED (${(maxScore * 100).toFixed(0)}% confidence)\n`);
        } else {
          // Even if HF is not confident, keep it if keyword score is high (≥6)
          // — HF models sometimes underperform on non-English or regional news
          if ((article._keywordScore || 0) >= 6) {
            article.relevanceScore = maxScore;
            relevantArticles.push(article);
            console.log(`    ✓ KEPT by high keyword score (HF: ${(maxScore * 100).toFixed(0)}%)\n`);
          } else {
            console.log(`    ✗ REJECTED (${(maxScore * 100).toFixed(0)}% confidence)\n`);
          }
        }
      } catch (error) {
        console.error(`    Error: ${error.message}`);
        // On HF API error, fall back to keyword score alone
        if ((article._keywordScore || 0) >= 4) {
          relevantArticles.push(article);
          console.log(`    ✓ KEPT (HF error fallback, keyword score ${article._keywordScore})\n`);
        }
      }
    }

    console.log(`\n Final relevant incidents: ${relevantArticles.length}\n`);
    return relevantArticles;
  }

  
  cleanHTMLandSpecialChars(text) {
    if (!text || typeof text !== "string") return "";

    
    text = text.replace(/\s*\[\+\d+\s*chars?\]/gi, "");
    text = text.replace(/\s*\[\d+\+?\s*chars?\]/gi, "");

    
    const boilerplatePatterns = [
      /Visit\s+CNN\.com\/[^\s.]*[^.]*\./gi,
      /Follow\s+us\s+on\s+Twitter\s+@\w+[^.]*\./gi,
      /Visit\s+the\s+CNN\s+[^.]+gallery[^.]*\./gi,
      /iReporter\s+photos[^.]*\./gi,
      /Sign\s+up\s+for\s+our\s+newsletter[^.]*\./gi,
      /Subscribe\s+to\s+our\s+[^.]+newsletter[^.]*\./gi,
      /Click\s+here\s+to\s+subscribe[^.]*\./gi,
      /Read\s+more\s+at\s+[^\s.]+/gi,
      /For\s+more\s+stories[^.]*\./gi,
      /To\s+read\s+the\s+full\s+story[^.]*\./gi,
    ];
    for (const pattern of boilerplatePatterns) {
      text = text.replace(pattern, "");
    }

    text = text.replace(/&[#a-zA-Z0-9]+;/g, " ");
    text = text.replace(/<[^>]*>/g, "");
    text = text.replace(/\[[+#]?\d+\s*\w*\]/g, "");
    text = text.replace(/[\x00-\x1F\x7F]/g, " ");
    text = text.replace(/\s+/g, " ").trim();
    return text;
  }

  
  getBestContentForSummary(article) {
    const content     = this.cleanHTMLandSpecialChars(article.content || "");
    const description = this.cleanHTMLandSpecialChars(article.description || "");
    const title       = this.cleanHTMLandSpecialChars(article.title || "");

    if (content.length > description.length + 50) return content.substring(0, 1024);
    if (description.length >= 80)                  return description.substring(0, 1024);
    return title;
  }

  
  cleanSummary(text) {
    if (!text || typeof text !== "string") return "";

    
    text = text.replace(/\s*\[\+\d+\s*chars?\]/gi, "");
    text = text.replace(/\s*\[\d+\+?\s*chars?\]/gi, "");

    
    
    text = text.replace(/\.{2,}/g, "");

    
    text = text.replace(/\s+[A-Z]\s*[.,]?$/g, "");
    text = text.replace(/\s+[A-Z]\s*\./g, ".");

    
    const trimmed = text.trim();
    const lastPunct = Math.max(
      trimmed.lastIndexOf("."),
      trimmed.lastIndexOf("!"),
      trimmed.lastIndexOf("?")
    );
    if (lastPunct > trimmed.length * 0.4) {
      
      text = trimmed.substring(0, lastPunct + 1);
    }

    
    text = text.replace(/\s+/g, " ").trim();

    return text;
  }

  
  async generateSummary(article) {
    try {
      const text = this.getBestContentForSummary(article);

      if (!text || text.length < 60) {
        return this.cleanSummary(
          this.cleanHTMLandSpecialChars(article.description || article.title)
        );
      }

      const result = await this.hf.summarization({
        model: this.models.summarization,
        inputs: text,
        parameters: { max_length: 300, min_length: 60, do_sample: false },
      });

      let summary = "";
      if (Array.isArray(result) && result.length > 0) {
        summary = result[0]?.summary_text || result[0];
      } else if (result?.summary_text) {
        summary = result.summary_text;
      } else if (typeof result === "string") {
        summary = result;
      }

      if (summary && typeof summary === "string" && summary.trim().length > 20) {
        
        return this.cleanSummary(this.cleanHTMLandSpecialChars(summary));
      }

      
      return this.cleanSummary(
        this.cleanHTMLandSpecialChars(article.description || article.title)
      );
    } catch (error) {
      console.error(`    Summarization error: ${error.message}`);
      return this.cleanSummary(
        this.cleanHTMLandSpecialChars(article.description || article.title)
      );
    }
  }

  
  async extractEntities(article) {
    try {
      const text = `${article.title}. ${article.description}`.substring(0, 512);
      const result = await this.hf.tokenClassification({
        model: this.models.ner,
        inputs: text,
      });
      if (!Array.isArray(result)) return [];
      const entities = [
        ...new Set(
          result
            .filter((e) => ["ORG", "LOC", "PER", "MISC"].includes(e.entity_group || e.entity))
            .map((e) => e.word.replace(/##/g, "").trim())
            .filter((w) => w.length > 2)
        ),
      ];
      return entities.slice(0, 8);
    } catch {
      return [];
    }
  }

  
  async classifySeverity(article) {
    try {
      const text = `${article.title}. ${article.description}`;
      const result = await this.hf.zeroShotClassification({
        model: this.models.classification,
        inputs: text,
        parameters: {
          candidate_labels: [
            "critical emergency",
            "high severity",
            "medium concern",
            "low impact",
          ],
        },
      });
      const severityMap = {
        "critical emergency": "Critical",
        "high severity":      "High",
        "medium concern":     "Medium",
        "low impact":         "Low",
      };
      let bestLabel = "medium concern";
      if (Array.isArray(result.labels))              bestLabel = result.labels[0];
      else if (result.label)                         bestLabel = result.label;
      else if (Array.isArray(result) && result[0])   bestLabel = result[0].label;
      return severityMap[bestLabel.toLowerCase()] || "Medium";
    } catch {
      return "Medium";
    }
  }

  
  async categorizeIncident(article) {
    try {
      const text = `${article.title}. ${article.description}`;
      const result = await this.hf.zeroShotClassification({
        model: this.models.classification,
        inputs: text,
        parameters: {
          candidate_labels: [
            "cyber attack",
            "military defense",
            "natural disaster",
            "terrorism",
            "public safety",
            "infrastructure failure",
          ],
        },
      });
      const categoryMap = {
        "cyber attack":          "Cyber Attack",
        "military defense":      "Defense Event",
        "natural disaster":      "Natural Disaster",
        terrorism:               "Terrorism",
        "public safety":         "Public Safety",
        "infrastructure failure":"Infrastructure",
      };
      let bestLabel = "public safety";
      if (Array.isArray(result.labels))              bestLabel = result.labels[0];
      else if (result.label)                         bestLabel = result.label;
      else if (Array.isArray(result) && result[0])   bestLabel = result[0].label;
      return categoryMap[bestLabel.toLowerCase()] || "Other";
    } catch {
      return "Other";
    }
  }

  
  async analyzeSentiment(article) {
    try {
      const text = `${article.title}. ${article.description}`.substring(0, 512);
      const result = await this.hf.textClassification({
        model: this.models.sentiment,
        inputs: text,
      });
      if (Array.isArray(result) && result[0]?.label) return result[0].label;
      if (result.label)                               return result.label;
      return "NEUTRAL";
    } catch {
      return "NEUTRAL";
    }
  }

  
  extractLocation(entities, article) {
    const demonymMap = {
      iranian: "Iran", russian: "Russia", chinese: "China",
      american: "United States", us: "United States",
      "u.s.": "United States", "u.s": "United States",
      british: "United Kingdom", ukrainian: "Ukraine",
      israeli: "Israel", "north korean": "North Korea",
      "south korean": "South Korea", indian: "India",
      pakistani: "Pakistan", french: "France", german: "Germany",
      japanese: "Japan", australian: "Australia", canadian: "Canada",
      brazilian: "Brazil", mexican: "Mexico", turkish: "Turkey",
      saudi: "Saudi Arabia", emirati: "UAE", thai: "Thailand",
      indonesian: "Indonesia", malaysian: "Malaysia",
    };
    const countries = [
      "United States","USA","America","China","India","UK","United Kingdom",
      "Britain","Russia","Japan","Germany","France","Canada","Australia",
      "Brazil","Mexico","Italy","Spain","South Korea","North Korea","Turkey",
      "Iran","Ukraine","Poland","Israel","Pakistan","Saudi Arabia","UAE",
      "Indonesia","Thailand","Malaysia","Nigeria","South Africa","Egypt",
      "Taiwan","Philippines","Vietnam","Bangladesh","Afghanistan","Iraq","Syria",
    ];
    const fullText = `${article.title} ${article.description}`;
    for (const entity of entities) {
      for (const country of countries) {
        if (entity.toLowerCase() === country.toLowerCase()) return country;
      }
    }
    for (const entity of entities) {
      const mapped = demonymMap[entity.toLowerCase()];
      if (mapped) return mapped;
    }
    for (const country of countries) {
      if (new RegExp(`\\b${country}\\b`, "i").test(fullText)) return country;
    }
    for (const [demonym, country] of Object.entries(demonymMap)) {
      if (new RegExp(`\\b${demonym}\\b`, "i").test(fullText)) return country;
    }
    const nonPersonEntities = entities.filter(
      (e) => e.length > 2 && !/^[A-Z][a-z]+ [A-Z][a-z]+$/.test(e)
    );
    return nonPersonEntities[0] || "Unknown";
  }

  
  generateImpact(sentiment, severity) {
    const impacts = {
      Critical: {
        POSITIVE: "Critical situation with potential for resolution. Immediate action required.",
        NEGATIVE: "Severe negative impact expected. Urgent response needed.",
        NEUTRAL:  "Critical incident requiring immediate assessment.",
      },
      High: {
        POSITIVE: "High-level incident with manageable outcomes.",
        NEGATIVE: "Significant negative impact likely. Enhanced monitoring required.",
        NEUTRAL:  "High severity incident requiring monitoring.",
      },
      Medium: {
        POSITIVE: "Medium-level incident with controlled impact.",
        NEGATIVE: "Moderate negative impact anticipated.",
        NEUTRAL:  "Medium severity incident under observation.",
      },
      Low: {
        POSITIVE: "Low-level incident with minimal impact.",
        NEGATIVE: "Minor negative impact expected.",
        NEUTRAL:  "Low severity incident for awareness.",
      },
    };
    return impacts[severity]?.[sentiment] || "Impact assessment pending.";
  }

  
  async analyzeIncident(article) {
    console.log(` Analyzing: ${article.title.substring(0, 70)}...`);
    try {
      console.log("    Running AI models...");
      const [summary, entities, severity, category, sentiment] = await Promise.all([
        this.generateSummary(article),
        this.extractEntities(article),
        this.classifySeverity(article),
        this.categorizeIncident(article),
        this.analyzeSentiment(article),
      ]);
      console.log(`    Complete!\n`);
      return {
        ...article,
        analysis: {
          summary,
          category,
          severity,
          entities,
          sentiment,
          location:    this.extractLocation(entities, article),
          impact:      this.generateImpact(sentiment, severity),
          analyzedAt:  new Date(),
          aiProvider:  "Hugging Face",
          cost:        "$0.00",
        },
      };
    } catch (error) {
      console.error(`    Error: ${error.message}\n`);
      return null;
    }
  }

  
  async generateIntelligenceReport(incidents) {
    console.log("\n GENERATING INTELLIGENCE REPORT...\n");

    const criticalCount = incidents.filter((i) => i.analysis?.severity === "Critical").length;
    const highCount     = incidents.filter((i) => i.analysis?.severity === "High").length;
    const mediumCount   = incidents.filter((i) => i.analysis?.severity === "Medium").length;
    const lowCount      = incidents.filter((i) => i.analysis?.severity === "Low").length;

    const locations = [...new Set(incidents.map((i) => i.analysis.location).filter(Boolean))];

    const categoryDist = {};
    incidents.forEach((inc) => {
      const cat = inc.analysis.category;
      categoryDist[cat] = (categoryDist[cat] || 0) + 1;
    });

    const threatLevel =
      criticalCount > 0 ? "HIGH" :
      highCount     > 2 ? "ELEVATED" :
      mediumCount   > 5 ? "MODERATE" : "LOW";

    const combinedText = incidents
      .map((inc) => `${inc.title}. ${inc.analysis.summary}`)
      .join(" ")
      .substring(0, 1024);

    let aiSummary = "";
    try {
      const summaryResult = await this.hf.summarization({
        model: this.models.summarization,
        inputs: combinedText,
        parameters: { max_length: 200, min_length: 50 },
      });
      aiSummary =
        summaryResult.summary_text || summaryResult[0]?.summary_text || "";
      // Clean the report summary too
      aiSummary = this.cleanHTMLandSpecialChars(aiSummary);
    } catch {
      aiSummary = `Analysis of ${incidents.length} security incidents across ${locations.length} regions.`;
    }

    const recommendations = [];
    if (criticalCount > 0) recommendations.push("URGENT: Address critical incidents immediately");
    if (highCount     > 0) recommendations.push("Enhanced monitoring for high-severity threats");
    recommendations.push("Continue routine intelligence collection");

    const executiveSummary = `
INTELLIGENCE REPORT — ${new Date().toLocaleDateString()}

EXECUTIVE SUMMARY:
${aiSummary}

THREAT ASSESSMENT: ${threatLevel}

STATISTICS:
• Total Incidents: ${incidents.length}
• Critical: ${criticalCount}
• High: ${highCount}
• Medium: ${mediumCount}
• Low: ${lowCount}
• Regions: ${locations.length}

CATEGORIES:
${Object.entries(categoryDist).map(([cat, count]) => `• ${cat}: ${count}`).join("\n")}

RECOMMENDATIONS:
${recommendations.map((r) => `• ${r}`).join("\n")}
    `.trim();

    console.log(" Report complete!\n");

    return {
      executiveSummary,
      totalIncidents: incidents.length,
      severityBreakdown: {
        Critical: criticalCount,
        High:     highCount,
        Medium:   mediumCount,
        Low:      lowCount,
      },
      categoryBreakdown:  categoryDist,
      locationBreakdown:  locations,
      threatLevel,
      generatedAt: new Date(),
    };
  }
}

module.exports = HuggingFaceAnalyzer;