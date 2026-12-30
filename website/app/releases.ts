const project = "azhou2003/heart-readr";
export const repository = `https://github.com/${project}`;

function downloads(version: string) {
  const base = `${repository}/releases/download/v${version}/HeartReadr-${version}`;
  return {
    version,
    release: `${repository}/releases/tag/v${version}`,
    mac: `${base}-macos-arm64.dmg`,
    windows: `${base}-windows-x64-setup.exe`,
  };
}

export async function latestDownloads() {
  try {
    const response = await fetch(`https://api.github.com/repos/${project}/releases/latest`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
    const { tag_name, draft, prerelease, assets } = await response.json();
    if (draft || prerelease || !/^v\d+\.\d+\.\d+$/.test(tag_name)) {
      throw new Error("Expected a stable release tag");
    }
    const links = downloads(tag_name.slice(1));
    const uploaded = new Set(
      assets.filter((asset: { state: string }) => asset.state === "uploaded")
        .map((asset: { browser_download_url: string }) => asset.browser_download_url),
    );
    if (!uploaded.has(links.mac) || !uploaded.has(links.windows)) {
      throw new Error("Waiting for both installers");
    }
    return links;
  } catch (error) {
    // Failed ISR refreshes keep the last successful page. A cold build needs a baseline.
    if (process.env.NEXT_PHASE !== "phase-production-build" && process.env.NODE_ENV === "production") {
      throw error;
    }
    console.warn("Using fallback downloads:", error);
    return downloads("0.1.4");
  }
}
