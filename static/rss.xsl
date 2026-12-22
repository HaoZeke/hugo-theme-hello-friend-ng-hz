<?xml version="1.0" encoding="utf-8"?>
<xsl:stylesheet version="1.0"
  xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:atom="http://www.w3.org/2005/Atom"
  xmlns:dc="http://purl.org/dc/elements/1.1/">
  <xsl:output method="html" doctype-system="about:legacy-compat" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html>
      <xsl:attribute name="lang">
        <xsl:choose>
          <xsl:when test="string-length(normalize-space(/rss/channel/language)) &gt; 0">
            <xsl:value-of select="normalize-space(/rss/channel/language)"/>
          </xsl:when>
          <xsl:otherwise>en</xsl:otherwise>
        </xsl:choose>
      </xsl:attribute>
      <head>
        <meta charset="utf-8"/>
        <meta name="viewport" content="width=device-width, initial-scale=1"/>
        <title><xsl:value-of select="/rss/channel/title"/> — RSS Feed</title>
        <style>
          :root {
            color-scheme: light dark;
            --bg: #fff;
            --bg2: #f3f3f3;
            --fg: #222;
            --muted: #565760;
            --border: #dcdcdc;
            --link: #095699;
          }
          @media (prefers-color-scheme: dark) {
            :root {
              --bg: #292a2d;
              --bg2: #3b3d42;
              --fg: #dfe1e8;
              --muted: #c1c3ce;
              --border: #4a4b50;
              --link: #91cdff;
            }
          }
          @supports (color: light-dark(white, black)) {
            :root {
              --bg: light-dark(#fff, #292a2d);
              --bg2: light-dark(#f3f3f3, #3b3d42);
              --fg: light-dark(#222, #dfe1e8);
              --muted: light-dark(#565760, #c1c3ce);
              --border: light-dark(#dcdcdc, #4a4b50);
              --link: light-dark(#095699, #91cdff);
            }
          }
          body {
            margin: 0 auto;
            max-width: 44rem;
            padding: 2rem 1.25rem 3rem;
            background: var(--bg);
            color: var(--fg);
            font: 1rem/1.6 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
          }
          header {
            padding-bottom: 1.25rem;
            margin-bottom: 1.5rem;
            border-bottom: 1px solid var(--border);
          }
          .banner {
            padding: 0.75rem 1rem;
            margin-bottom: 1.25rem;
            background: var(--bg2);
            border: 1px solid var(--border);
            border-radius: 6px;
            font-size: 0.9rem;
            color: var(--muted);
          }
          h1 { margin: 0 0 0.35rem; font-size: 1.75rem; line-height: 1.2; }
          a { color: var(--link); text-underline-offset: 0.18em; }
          ol { list-style: none; padding: 0; margin: 0; }
          li {
            padding: 1rem 0;
            border-bottom: 1px solid var(--border);
          }
          li h2 { margin: 0 0 0.3rem; font-size: 1.15rem; line-height: 1.3; }
          .meta { font-size: 0.85rem; color: var(--muted); margin: 0 0 0.4rem; }
          .summary { margin: 0; color: var(--muted); font-size: 0.95rem; }
        </style>
      </head>
      <body>
        <div class="banner">
          <strong>This is an RSS feed.</strong> Copy the URL from your browser address bar into your feed reader (such as OwlRSS, NetNewsWire, Feedbin, or Miniflux) to subscribe.
        </div>
        <header>
          <h1><xsl:value-of select="/rss/channel/title"/></h1>
          <p class="meta">
            <xsl:value-of select="/rss/channel/description"/>
            <xsl:text> · </xsl:text>
            <a>
              <xsl:attribute name="href"><xsl:value-of select="/rss/channel/link"/></xsl:attribute>
              Visit website
            </a>
          </p>
        </header>
        <main>
          <ol role="list">
            <xsl:for-each select="/rss/channel/item">
              <li>
                <h2>
                  <a>
                    <xsl:attribute name="href"><xsl:value-of select="link"/></xsl:attribute>
                    <xsl:value-of select="title"/>
                  </a>
                </h2>
                <p class="meta">
                  <xsl:value-of select="pubDate"/>
                  <xsl:if test="dc:creator">
                    <xsl:text> · </xsl:text>
                    <xsl:value-of select="dc:creator"/>
                  </xsl:if>
                </p>
              </li>
            </xsl:for-each>
          </ol>
        </main>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>
