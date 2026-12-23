---
title: "R Code That Readers Can Run"
date: 2026-11-20
description: "The R code of this article runs in the page, and readers can change it first."
runCode: true
tags: ["r"]
categories: ["Showcase"]
author: ["Jane Doe"]
---

The code of this article runs in your browser. **Run** starts a listing, after those above it that have not run yet. **Edit** lets you change it first, and **Reset** brings the old code back. Nothing is downloaded before the first run, and what comes then is from this site.

## How long is the next wait?

Old Faithful is a geyser. R comes with a table that has the length of its eruptions, and of the pauses between them, in minutes.

```r
library(glue)

longest <- max(faithful$eruptions)
glue("The longest of {nrow(faithful)} eruptions took {longest} minutes.")
```

The longer an eruption was, the longer is the wait for the next one:

```r
model <- lm(waiting ~ eruptions, data = faithful)
round(coef(model), 1)
```

A plot comes out below the code that draws it.

```r
plot(waiting ~ eruptions, data = faithful, pch = 19, col = "steelblue",
     xlab = "Length of the eruption (minutes)",
     ylab = "Wait for the next one (minutes)")
abline(model, lwd = 2)
```

## A listing without the buttons

Some code only makes sense on your own computer. With `{run=false}` behind its language, a listing keeps the Copy button alone:

```r {run=false}
install.packages("glue")
```
