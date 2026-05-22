const axios = require("axios");

class NewsCollector {
  constructor(apiKey) {
    this.apiKey = apiKey;
    this.baseUrl = "https://newsapi.org/v2";
  }

  async collectNews(keywords, days = 7) {
    try {
      console.log(" Starting news collection...");
      const fromDate = new Date();
      fromDate.setDate(fromDate.getDate() - days);
      const queryString = Array.isArray(keywords)
        ? keywords.join(" OR ")
        : keywords;
      const params = {
        q: queryString,
        from: fromDate.toISOString(),
        sortBy: "publishedAt",
        language: "en",
        apiKey: this.apiKey,
        pageSize: 100,
      };
      console.log(` Query: "${queryString}"\n`);
      const response = await axios.get(`${this.baseUrl}/everything`, {
        params,
      });
      console.log(
        ` Collected ${response.data.articles.length} articles from ${response.data.totalResults} total\n`
      );
      return response.data.articles;
    } catch (error) {
      console.error(" News collection failed:", error.message);
      throw new Error("Failed to collect news. Check your News API key!");
    }
  }

  cleanHTMLandSpecialChars(text) {
    if (!text || typeof text !== "string") return "";

    
    text = text.replace(/\s*\[\+\d+\s*chars?\]/gi, "");
    text = text.replace(/\s*\[\d+\+?\s*chars?\]/gi, "");   // alternate form

    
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

  processArticles(articles) {
    console.log(" Processing articles...");
    const processed = articles
      .filter((article) => article.title && article.description)
      .filter((article) => article.title.length > 10)
      .map((article) => ({
        title:       this.cleanHTMLandSpecialChars(article.title),
        description: this.cleanHTMLandSpecialChars(article.description || ""),
        content:     this.cleanHTMLandSpecialChars(article.content || ""),
        source:      article.source.name,
        url:         article.url,
        publishedAt: article.publishedAt,
        author:      article.author,
        imageUrl:    article.urlToImage,
      }));
    console.log(` Processed ${processed.length} valid articles\n`);
    return processed;
  }
}

module.exports = NewsCollector;