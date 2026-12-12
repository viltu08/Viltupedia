# Portfolio content

Everything on the homepage comes from `content.json`. Images and videos go in `portfolio/media/`.

## Sections

Each section is one big accordion row. The order in `content.json` is the order on the page.

| type     | Opens into                                   | Used for                          |
|----------|----------------------------------------------|-----------------------------------|
| `panels` | full-screen panels, text left, visual right | The Good Stuff, At WXY, Recognition |
| `list`   | a compact list with area filters             | More Projects                     |
| `text`   | paragraphs and links                         | About                             |
| `link`   | goes straight to a page                      | Viltupedia                        |

Section fields: `id` (used in links, e.g. `vishakharuhela.com/#at-wxy`), `title`, `type`,
`open: true` (opens on load, use on one section only), `label` (optional text on the right of the row),
`note` (optional line under the bar, e.g. the WXY credit).

## A panel (The Good Stuff, At WXY, Recognition)

```json
{
  "kicker": "Information and Space · 2024",
  "title": "Project name",
  "details": ["Venue, City", "Jan 2025 – Mar 2025"],
  "role": "What you did",
  "description": "Two or three sentences.",
  "links": [
    { "label": "View project →", "url": "projects/project-name.html" },
    { "label": "View on wxystudio.com", "url": "https://wxystudio.com/..." }
  ],
  "visual": { "type": "image", "src": "portfolio/media/project-name.jpg", "alt": "What it shows", "credit": "Photo: Name" }
}
```

- Leave out any field you don't need.
- The first link to a page on your site also makes the title clickable.
- Links to other sites get ↗ and open in a new tab automatically.
- For a video, use `"type": "video"` and add a `"poster"` still image. Videos play silently on a loop
  while their panel is on screen. Keep loops short (5–15 s) and under about 8 MB.

## A list item (More Projects)

```json
{ "title": "Project name", "area": "Type and Language", "year": "2024", "url": "projects/project-name.html" }
```

`area` must match one of the section's `areas` exactly.
