---
type: series
date: {{date}}
created: {{created}}
updated: {{updated}}
title: {{title}}
genre: {{genres}}
author: {{authors}}
state: to read
sticker: 1f4da
aliases: {{aliases}}
---

[[Books]] | {{authorLinks}}

# {{title}}

## Description

## Books

```dataview
table without id
  ("![cover|100](" + cover + ")") as cover, link(author) as author, link(file.link) as title, series, seriesIndex as index, genre, state
where type = "book" and series = this.title
sort seriesIndex
```
