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

struct WriteAccess {
  # The repositories that the author of a site can write to.

  schemaVersion @0 :UInt32;

  organizations @1 :List(Organization);
}

struct Organization {
  name @0 :Text;

  forge @1 :Text;
  # The ID of the forge that hosts it, for example "github".

  host @2 :Text;
  # The domain of that forge.

  url @3 :Text;
  # Empty when it is https://<host>/<name>.

  count @4 :UInt32;
  # Public and private repositories together.

  privateCount @5 :UInt32;

  repositories @6 :List(Repository);
  # The public ones. The names of the others are not in the file.
}

struct Repository {
  name @0 :Text;

  access @1 :Text;
  # What the author can do there, for example "admin". Pages show the word that a
  # site has chosen, so this is not an enum.

  url @2 :Text;
  # Empty when it is https://<host>/<name of the organization>/<name>.
}
