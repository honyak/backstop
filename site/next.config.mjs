// Static export. Set SITE_BASE_PATH (for example "/backstop") when the site is served
// from a sub-path; leave it unset to serve from the root.
const basePath = (process.env.SITE_BASE_PATH ?? "").replace(/\/+$/, "");

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  trailingSlash: true,
  ...(basePath && { basePath }),
  images: { unoptimized: true },
  reactStrictMode: true,
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
