// Starts the worker in which MathJax turns formulas into speech and braille. MathJax itself starts it from
// a "blob:" address, which a strict policy forbids. This is a file of the site, and its address says
// where the files of MathJax are.

declare function importScripts(address: string): void;

const files = new URLSearchParams(location.search);
// MathJax's file looks here for the words and rules of each language.
Object.assign(self, { maps: files.get("maps") });
importScripts(files.get("worker") ?? "");

export {};
