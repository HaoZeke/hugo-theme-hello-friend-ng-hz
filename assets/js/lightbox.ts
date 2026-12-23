// The images of an article open in a viewer.

import { mountImages } from "./lib/article-images.ts";
import { imageViewer } from "./lib/image-viewer.ts";

const article = document.querySelector(".post-content") ?? document.querySelector("main article");
if (article) mountImages(article, imageViewer());
