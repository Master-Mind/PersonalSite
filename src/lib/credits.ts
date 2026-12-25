import assets from "../../assets.json";

interface Asset {
  license?: string;
  author?: string;
  source?: string;
}

export interface Credit {
  what: string;
  author: string;
  source: string;
  license: string;
  licenseUrl: string;
}

function licenseUrl(id: string) {
  if (id === "CC0-1.0") return "https://creativecommons.org/publicdomain/zero/1.0/";
  const [, kind, version] = id.match(/^CC-(.+)-([\d.]+)$/) ?? [];
  return kind ? `https://creativecommons.org/licenses/${kind.toLowerCase()}/${version}/` : "";
}

/** Who made a demo's files, from assets.json. One entry per source. */
export function creditsFor(demo: string): Credit[] {
  const groups = new Map<string, { asset: Asset; names: string[] }>();
  for (const [path, asset] of Object.entries(assets as Record<string, Asset>)) {
    if (!path.startsWith(`${demo}/`) || !asset.source || asset.license === "own") continue;
    const group = groups.get(asset.source) ?? { asset, names: [] };
    group.names.push(path.slice(demo.length + 1).replace(/\.\w+$/, ""));
    groups.set(asset.source, group);
  }
  return [...groups.values()].map(({ asset, names }) => {
    const folder = names[0].includes("/") ? names[0].split("/")[0] : "";
    let what = names.map(name => name.split("/").pop()).join(", ");
    if (folder === "sounds") what += names.length > 1 ? " sounds" : " sound";
    else if (folder) what = folder;
    return {
      what,
      author: asset.author ?? "",
      source: asset.source ?? "",
      license: (asset.license ?? "").replace(/^(CC-?.*?)-(\d)/, "$1 $2").replace("CC-", "CC "),
      licenseUrl: licenseUrl(asset.license ?? ""),
    };
  });
}
