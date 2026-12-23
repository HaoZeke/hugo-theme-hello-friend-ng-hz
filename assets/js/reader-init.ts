// Runs before the page is drawn. An address that names a book shows the book, and not the shelf.

if (new URLSearchParams(location.search).get("book")) document.documentElement.dataset.reading = "";

export {};
