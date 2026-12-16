import { expect, test } from "bun:test";
import { searchText } from "./search-text";

test("an article title becomes the text a person types", () => {
  const cases: [string, string, string | null][] = [
    ["en", "Star_Wars", "star wars"],
    ["en.m", "Star_Wars:_Episode_IV_–_A_New_Hope", "star wars: episode iv – a new hope"],
    ["en", "Caf%C3%A9", "café"],
    ["en", "Bad%ZZ", null],
    ["de", "Berlin", null],
    ["en", "Main_Page", null],
    ["en", "Special:Search", null],
    ["en", "User_talk:Someone", null],
    ["en", "File:Map.png", null],
    ["en", "C:\\path", null],
  ];
  for (const [project, title, text] of cases) expect(searchText(project, title), title).toBe(text);
});
