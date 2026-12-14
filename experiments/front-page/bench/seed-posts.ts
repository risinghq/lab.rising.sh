import { seeded } from "@lab/bench-kit/random";
import { FRONT_PAGE_SIZE } from "../src/post";

export const PEOPLE = 1_000_000;
export const POSTS = 20_000;
/** Likes in the seed come from the people below this id, and new ones from those above. */
export const SEED_LIKERS = 50_000;

/** Whether the posts on the front page have collected likes yet. */
export type Popularity = "fresh" | "popular";

export interface SeedPost {
  id: number;
  title: string;
  summary: string;
  body: string;
  authorId: number;
  likes: number;
  publishedAt: string;
}

const NEWEST_AT = Date.UTC(2026, 0, 1);
const BETWEEN_POSTS_MS = 10 * 60_000;

const WORDS =
  `the of and to in a is that for it was on are with as they be at one have this from or had by hot but some what there we can out other were all your when up use word how said an each she which do their time if will way about many then them would write like so these her long make thing see him two has look more day could go come did my sound no most number who over know water than call first people may down side been now find any new work part take get place made live where after back little only round man year came show every good me give our under name very through just form much great think say help low line before turn cause same mean differ move right boy old too does tell sentence set three want air well also play small end put home read hand port large spell add even land here must big high such follow act why ask men change went light kind off need house picture try us again animal point mother world near build self earth father head stand own page should country found answer school grow study still learn plant cover food sun four thought let keep eye never last door between city tree cross since hard start might story saw far sea draw left late run while press close night real life few stop open seem together next white children begin got walk example ease paper often always music those both mark book letter until mile river car feet care second group carry took rain eat room friend began idea fish mountain north once base hear horse cut sure watch color face wood main enough plain girl usual young ready above ever red list though feel talk bird soon body dog family direct pose leave song measure state product black short numeral class wind question happen complete ship area half rock order fire south problem piece told knew pass farm top whole king size heard best hour better true during hundred remember step early hold west ground interest reach fast five sing listen six table travel less morning ten simple several vowel toward war lay against pattern slow center love person money serve appear road map science rule govern pull cold notice voice fall power town fine certain fly unit lead cry dark machine note wait plan figure star box noun field rest correct able pound done beauty drive stood contain front teach week final gave green quick develop sleep warm free minute strong special mind behind clear tail produce fact street inch lot nothing course stay wheel full force blue object decide surface deep moon island foot yet busy test record boat common gold possible plane age dry wonder laugh thousand ago ran check game shape yes cool miss brought heat snow bed bring sit perhaps fill east weight language among`.split(
    /\s+/,
  );

/** The same posts on every run, oldest first. */
export function* seedPosts(popularity: Popularity): Generator<SeedPost> {
  const random = seeded(1);
  const words = (count: number) =>
    Array.from(
      { length: count },
      () => WORDS[Math.floor(random() * WORDS.length)],
    ).join(" ");
  for (let id = 1; id <= POSTS; id++) {
    const onFrontPage = id > POSTS - FRONT_PAGE_SIZE;
    yield {
      id,
      title: words(9),
      summary: words(25),
      body: words(400),
      authorId: 1 + Math.floor(random() * PEOPLE),
      likes: !onFrontPage ? 50 : popularity === "popular" ? SEED_LIKERS : 4,
      publishedAt: new Date(
        NEWEST_AT - (POSTS - id) * BETWEEN_POSTS_MS,
      ).toISOString(),
    };
  }
}
