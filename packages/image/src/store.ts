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

    add(req: ImageRequest) {
        this.requests.set(req.outputPath, req);
    }

    getAll(): ImageRequest[] {
        return Array.from(this.requests.values());
    }

    clear() {
        this.requests.clear();
    }
}
