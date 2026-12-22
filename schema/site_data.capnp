@0xa0586b31d59d2e77;

# Data files that a built site serves to its own scripts.
#
# Fields are only ever added. A change that an older reader would misread needs
# a new schemaVersion, and a reader refuses a version it does not know.

struct SearchIndex {
  # One entry for each page that search covers, without the page text.

  schemaVersion @0 :UInt32;

  revision @1 :Text;
  # Digest of the index.json this was made from. The matching SearchText carries
  # the same value, so a reader can tell when a deploy landed between the two.

  pages @2 :List(Page);
}

struct SearchText {
  # The page text for a SearchIndex.

  schemaVersion @0 :UInt32;

  revision @1 :Text;

  bodies @2 :List(Text);
  # In the order of SearchIndex.pages, and of the same length.
}

struct Page {
  title @0 :Text;
  link @1 :Text;
  section @2 :Text;
  snippet @3 :Text;

  date @4 :Text;
  # As shown to a reader, for example "Dec 21, 2026".

  isoDate @5 :Text;
  # As sorted and filtered, YYYY-MM-DD.

  readingTime @6 :UInt32;
  # Minutes.

  tags @7 :List(Text);
  categories @8 :List(Text);
  terms @9 :List(Term);
}

struct Term {
  kind @0 :Text;
  # The taxonomy, for example "tags". A site can define its own, so this is not
  # an enum.

  title @1 :Text;
  path @2 :Text;
}
