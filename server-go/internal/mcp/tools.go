package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strconv"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// textResult wraps an arbitrary JSON-able value as a single text content block,
// matching server/mcp.ts's text() helper (JSON.stringify(data, null, 2)).
func textResult(v any) (*mcp.CallToolResult, any, error) {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return nil, nil, err
	}
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.TextContent{Text: string(b)}}}, nil, nil
}

// NewServer builds the FeedOverflow MCP server: the 13 tools of the Node
// original (server/mcp.ts, legacy_server_node branch) plus get_keyword_trend and
// search_articles, each a thin call into the loopback API at 127.0.0.1:port.
func NewServer(port int) *mcp.Server {
	c := newClient(port)
	server := mcp.NewServer(&mcp.Implementation{Name: "feedoverflow", Version: "1.0.0"}, nil)

	// --- Feeds ---

	mcp.AddTool(server, &mcp.Tool{
		Name:        "list_feeds",
		Description: "List all subscribed RSS feeds with their id, name, and URL.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, _ any) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/feeds")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	type addFeedInput struct {
		URL  string `json:"url" jsonschema:"RSS feed URL"`
		Name string `json:"name,omitempty" jsonschema:"Display name; defaults to feed title if omitted"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "add_feed",
		Description: "Subscribe to a new RSS feed by URL.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in addFeedInput) (*mcp.CallToolResult, any, error) {
		res, err := c.post(ctx, "/api/feeds", map[string]any{"url": in.URL, "name": in.Name})
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	type renameFeedInput struct {
		ID   string `json:"id" jsonschema:"Feed ID from list_feeds"`
		Name string `json:"name" jsonschema:"New display name"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "rename_feed",
		Description: "Rename an existing feed.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in renameFeedInput) (*mcp.CallToolResult, any, error) {
		res, err := c.patch(ctx, "/api/feeds/"+url.PathEscape(in.ID), map[string]any{"name": in.Name})
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	type archiveFeedInput struct {
		ID       string `json:"id" jsonschema:"Feed ID from list_feeds"`
		Archived bool   `json:"archived" jsonschema:"true to archive (stop updating while keeping history), false to unarchive"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "archive_feed",
		Description: "Archive or unarchive a feed. Archived feeds stop polling/updating while keeping all stored articles readable and searchable.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in archiveFeedInput) (*mcp.CallToolResult, any, error) {
		res, err := c.patch(ctx, "/api/feeds/"+url.PathEscape(in.ID), map[string]any{"archived": in.Archived})
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	type feedIDInput struct {
		ID string `json:"id" jsonschema:"Feed ID from list_feeds"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "delete_feed",
		Description: "Unsubscribe from a feed and remove it from the list.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in feedIDInput) (*mcp.CallToolResult, any, error) {
		res, err := c.delete(ctx, "/api/feeds/"+url.PathEscape(in.ID))
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	type importOPMLInput struct {
		OPML string `json:"opml" jsonschema:"OPML XML content as a string"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "import_opml",
		Description: "Bulk-import feeds from an OPML XML string. Returns count of imported and skipped feeds.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in importOPMLInput) (*mcp.CallToolResult, any, error) {
		res, err := c.post(ctx, "/api/feeds/import-opml", map[string]any{"opml": in.OPML})
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	// --- Articles ---
	//
	// The list endpoints strip the RSS summary by default (the browser's list
	// panes never render it), so every list tool asks for it back with
	// `?summary=1`: an agent has no reader pane to open, and a list of bare
	// titles is not enough to decide what is worth fetching in full.
	//
	// The two cross-feed tools also pin `?mode=digest`, the per-feed fair share,
	// rather than leaving the default `latest`. Both modes cap at LIST_LIMIT, so
	// this does not shrink the response — it changes who fills it: under `latest`
	// one high-volume feed can take the whole window, which for an agent asking
	// "what's new" reads as the other subscriptions having published nothing.

	mcp.AddTool(server, &mcp.Tool{
		Name: "get_all_articles",
		Description: "Get the latest articles across all feeds, sorted by date descending, balanced so " +
			"one high-volume feed cannot crowd out the rest. Each article includes its RSS summary; " +
			"use fetch_article_content for the full text.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, _ any) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/all-articles?mode=digest&summary=1")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	mcp.AddTool(server, &mcp.Tool{
		Name: "get_today_articles",
		Description: "Get the articles published today across all feeds, balanced so one high-volume feed " +
			"cannot crowd out the rest. Each article includes its RSS summary; use fetch_article_content " +
			"for the full text.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, _ any) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/today?mode=digest&summary=1")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_starred_articles",
		Description: "Get all starred/bookmarked articles.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, _ any) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/starred")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	type feedArticlesInput struct {
		FeedID string `json:"feed_id" jsonschema:"Feed ID from list_feeds"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name: "get_feed_articles",
		Description: "Get the latest articles (up to 50) from a specific feed, each with its RSS summary; " +
			"use fetch_article_content for the full text.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in feedArticlesInput) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/feeds/"+url.PathEscape(in.FeedID)+"/articles?summary=1")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	// Buckets give the shape; the 30 newest matching headlines explain the latest
	// bars without handing an agent the full 500-row list.
	type keywordTrendInput struct {
		Query string `json:"query" jsonschema:"Keyword; separate synonyms with | (e.g. 英伟达|Nvidia)"`
		Days  int    `json:"days,omitempty" jsonschema:"Window in days: 7, 30 (default) or 90"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name: "get_keyword_trend",
		Description: "Count articles mentioning a keyword per local day over the last 7/30/90 days, with each " +
			"day's total article count and the 30 newest matching articles. Matches title and summary " +
			"(whole words for Latin keywords), not the article body.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in keywordTrendInput) (*mcp.CallToolResult, any, error) {
		days := in.Days
		if days == 0 {
			days = 30
		}
		res, err := c.get(ctx, "/api/trend?q="+url.QueryEscape(in.Query)+"&days="+strconv.Itoa(days)+"&limit=30")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	// The same search the web UI's search box runs: one literal substring, so the
	// description steers the model to one term per call and synonyms in turn. It
	// always asks for total: an agent needs "N matches, here are the newest 100"
	// to know whether to page on, and it has no list to scroll.
	type searchArticlesInput struct {
		Query   string `json:"query" jsonschema:"Text to look for, matched as one literal substring (one term works best)"`
		FeedID  string `json:"feed_id,omitempty" jsonschema:"Only search this feed (ID from list_feeds)"`
		Starred bool   `json:"starred,omitempty" jsonschema:"Only search starred articles"`
		Before  string `json:"before,omitempty" jsonschema:"Only articles published before this date, e.g. 2026-09-01 (local midnight) or an ISO time"`
		Cursor  string `json:"cursor,omitempty" jsonschema:"The next value of a previous call with the same query and filters, for the following page"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name: "search_articles",
		Description: "Search every stored article, not just recent ones, for a keyword in the title, the " +
			"translated title, the RSS summary or the stored body. The query is one literal substring " +
			"(case-insensitive for Latin letters): search one term at a time and try synonyms or the " +
			"other language (英伟达, Nvidia) in separate calls. Returns up to 100 matches per call, newest " +
			"first, each with a summary of up to 300 characters, plus total (all matches for these " +
			"filters) and next. For older matches, call again with the same arguments and cursor set to " +
			"next (null on the last page), or set before to jump to a date. Use fetch_article_content " +
			"for the full text.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in searchArticlesInput) (*mcp.CallToolResult, any, error) {
		if in.FeedID != "" && in.Starred {
			return nil, nil, errors.New("pass feed_id or starred, not both")
		}
		path := "/api/search?q=" + url.QueryEscape(in.Query) + "&count=1"
		switch {
		case in.FeedID != "":
			path += "&scope=feed&feedId=" + url.QueryEscape(in.FeedID)
		case in.Starred:
			path += "&scope=starred"
		}
		if in.Before != "" {
			path += "&before=" + url.QueryEscape(in.Before)
		}
		if in.Cursor != "" {
			path += "&cursor=" + url.QueryEscape(in.Cursor)
		}
		res, err := c.get(ctx, path)
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	mcp.AddTool(server, &mcp.Tool{
		Name:        "get_starred_count",
		Description: "Get the total count of starred articles.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, _ any) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/starred/count")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	// --- Article state ---

	type toggleStarInput struct {
		ID        string `json:"id" jsonschema:"Article ID (12-char MD5 hash)"`
		FeedID    string `json:"feedId" jsonschema:"Feed ID the article belongs to"`
		FeedName  string `json:"feedName" jsonschema:"Display name of the feed"`
		Title     string `json:"title" jsonschema:"Article title"`
		Link      string `json:"link" jsonschema:"Article URL"`
		PubDate   string `json:"pubDate" jsonschema:"Publication date in ISO format"`
		Summary   string `json:"summary,omitempty" jsonschema:"Article summary/snippet"`
		Content   string `json:"content,omitempty" jsonschema:"Full article HTML content"`
		Author    string `json:"author,omitempty" jsonschema:"Article author"`
		IsStarred bool   `json:"isStarred,omitempty" jsonschema:"Current starred state, if known"`
		Starred   bool   `json:"starred" jsonschema:"true to star, false to unstar"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name:        "toggle_star",
		Description: "Star or unstar an article. Pass the full article object and the desired starred state.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in toggleStarInput) (*mcp.CallToolResult, any, error) {
		article := map[string]any{
			"id": in.ID, "feedId": in.FeedID, "feedName": in.FeedName, "title": in.Title,
			"link": in.Link, "pubDate": in.PubDate, "summary": in.Summary, "content": in.Content,
			"author": in.Author, "isStarred": in.IsStarred,
		}
		res, err := c.post(ctx, "/api/articles/star", map[string]any{"article": article, "starred": in.Starred})
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	// --- Current article ---

	mcp.AddTool(server, &mcp.Tool{
		Name: "get_current_article",
		Description: "Get the article currently open in the RSS reader UI. Returns the full article object " +
			"including title, link, summary, content, author, feed name, and starred state. Use this when the " +
			"user says 'this article', 'the current article', or 'what I'm reading'.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, _ any) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/current-article")
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	// --- Content ---

	type fetchContentInput struct {
		URL string `json:"url" jsonschema:"Article URL"`
	}
	mcp.AddTool(server, &mcp.Tool{
		Name: "fetch_article_content",
		Description: "Fetch the full readable content of an article from its original URL using Mozilla " +
			"Readability. Use when the article summary is truncated.",
	}, func(ctx context.Context, _ *mcp.CallToolRequest, in fetchContentInput) (*mcp.CallToolResult, any, error) {
		res, err := c.get(ctx, "/api/fetch-content?url="+url.QueryEscape(in.URL))
		if err != nil {
			return nil, nil, err
		}
		return textResult(res)
	})

	return server
}
