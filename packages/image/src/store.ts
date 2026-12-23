export interface ImageRequest {
    /** The original source path, e.g., 'src/images/hero.jpg' */
    src: string;
    /** Output width */
    width: number;
    /** Output height (optional, calculated from aspectRatio) */
    height?: number;
    /** Output position/fit for cropping (optional) */
    position?: string;
    /** Output format */
    format: 'webp' | 'avif' | 'jpg' | 'png';
    /** Output file name relative to the site root, e.g., 'assets/images/hero-400w.webp' */
    outputPath: string;
}

export class ImageStore {
    private requests = new Map<string, ImageRequest>();
    private baseDir?: string;

    setBaseDir(dir: string) {
        this.baseDir = dir;
    }

    getBaseDir(): string | undefined {
        return this.baseDir;
    }

    add(req: ImageRequest) {
        const existing = this.requests.get(req.outputPath);
        if (
            existing &&
            (existing.src !== req.src ||
                existing.position !== req.position ||
                existing.width !== req.width ||
                existing.height !== req.height ||
                existing.format !== req.format)
        ) {
            console.warn(
                `[vite-plugin-liquid-image] Output path collision at "${req.outputPath}" between "${existing.src}" and "${req.src}".`
            );
        }
        this.requests.set(req.outputPath, req);
    }

    getAll(): ImageRequest[] {
        return Array.from(this.requests.values());
    }

    clear() {
        this.requests.clear();
    }
}
