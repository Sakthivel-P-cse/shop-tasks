import { expect, it, vi } from "vitest";

const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]).buffer;

vi.mock("expo-file-system", () => ({
  Paths: { document: "file:///doc" },
  Directory: class {},
  File: class {
    arrayBuffer = async () => photo;
  },
}));
vi.mock("./auth", () => ({ api: { request: async () => ({ key: "k", url: "http://store/k" }) } }));

it("uploads the bytes of the photo file, not a fetch of its file:// address", async () => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response());
  vi.stubGlobal("fetch", fetchMock);
  const { uploadPhoto } = await import("./offline");

  await uploadPhoto("run", "file:///cache/%2540anonymous/photo.jpg");

  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["http://store/k"]);
  expect(fetchMock.mock.calls[0][1]?.body).toBe(photo);
});
