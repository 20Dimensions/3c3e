import { defineConfig } from "vite";
import { liquidSitePlugin } from "../src/vite/plugin.js";
import { liquidImagePlugin } from "@20dimensions/vite-plugin-liquid-image";

export default defineConfig({
    root: "playground",
    plugins: [
        liquidSitePlugin({
            domain: "https://demo.example.com",
            defaultLanguage: "en",
            plugins: [
                liquidImagePlugin({
                    formats: ["avif", "webp", "original"],
                    multipliers: [1, 2],
                    quality: 80,
                    baseDir: "playground",
                    presets: {
                        hero: [
                            {
                                media: "(max-width: 600px)",
                                width: 400,
                                sizes: "100vw",
                                aspectRatio: "16:9"
                            },
                            {
                                media: "default",
                                width: 1200,
                                sizes: "1200px",
                                aspectRatio: "21:9"
                            }
                        ],
                        card: [
                            {
                                media: "default",
                                width: 400,
                                sizes: "(max-width: 800px) 100vw, 400px",
                                aspectRatio: "4:3"
                            }
                        ]
                    }
                })
            ]
        })
    ],
});
