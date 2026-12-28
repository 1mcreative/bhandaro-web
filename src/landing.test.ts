import en from "../index.html?raw";
import hi from "../hi/index.html?raw";

const shape = (html: string) => {
  const d = new DOMParser().parseFromString(html, "text/html");
  return [...d.querySelectorAll("section, h1, h2, h3, dt, summary, img, a.btn")].map((e) => e.tagName + (e.id && `#${e.id}`));
};

test("the Hindi and English product pages have the same content, and both lead to the sign-up form", () => {
  expect(shape(hi)).toEqual(shape(en));
  expect(en).toContain('class="btn" href="./app/#/register"');
  expect(hi).toContain('class="btn" href="../app/#/register"');
});
