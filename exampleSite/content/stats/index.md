+++
title = "Adoption Stats"
description = "Build-time open-source adoption metrics rendered with the Meerkat rollup shortcode."
date = "2026-12-15"
author = ["Jane Doe"]
+++

The dashboard below is rendered entirely at Hugo build time from `data/adoption_rollup.json` using the `meerkat-rollup` shortcode, making zero runtime network requests.

{{< meerkat-rollup >}}
