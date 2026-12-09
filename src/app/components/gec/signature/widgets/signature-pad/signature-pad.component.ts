import {CommonModule} from '@angular/common';
import {
    AfterViewInit, Component, ElementRef, EventEmitter,
    HostListener, Input, OnDestroy, Output, ViewChild
} from '@angular/core';
import {FormsModule} from '@angular/forms';

/**
 * Tracé d'une signature ou d'un paraphe.
 *
 * Trois provenances possibles, dans l'ordre où elles servent réellement :
 *  - le **spécimen enregistré** (fourni par le parent), repris d'un clic ;
 *  - un **tracé à la volée** à la souris, au doigt ou au stylet ;
 *  - une **image importée**, typiquement le scan d'une signature manuscrite.
 *
 * Le résultat est un PNG à fond transparent, **détouré au plus près** du
 * tracé : sans ce détourage, la signature se retrouverait minuscule au milieu
 * d'un grand rectangle vide une fois placée dans son cartouche.
 */
@Component({
    selector: 'app-signature-pad',
    imports: [CommonModule, FormsModule],
    templateUrl: './signature-pad.component.html',
    styleUrl: './signature-pad.component.scss',
})
export class SignaturePadComponent implements AfterViewInit, OnDestroy {

    /** « Signature » ou « Paraphe » : change les libellés, pas le mécanisme. */
    @Input() intitule = 'Signature';
    /** Spécimen déjà enregistré pour cette personne, en data-URL. */
    @Input() specimen = '';
    /** Nom affiché en rappel, pour éviter de signer à la place d'un autre. */
    @Input() nom = '';

    @Output() valide = new EventEmitter<{ trace: string; enregistrerSpecimen: boolean }>();
    @Output() ferme = new EventEmitter<void>();

    @ViewChild('toile') toileRef!: ElementRef<HTMLCanvasElement>;

    /** Onglet courant : tracer, reprendre le spécimen, importer une image. */
    onglet: 'tracer' | 'specimen' | 'importer' = 'tracer';
    /** Image importée, en data-URL, avant validation. */
    importee = '';
    /** Mémoriser ce tracé comme spécimen pour les prochaines fois. */
    enregistrerSpecimen = true;
    erreur = '';

    private ctx: CanvasRenderingContext2D | null = null;
    private dessine = false;
    private vide = true;
    private dernier: { x: number; y: number } | null = null;

    ngAfterViewInit(): void {
        // Le spécimen est le cas courant : on l'ouvre en premier s'il existe.
        if (this.specimen) this.onglet = 'specimen';
        this.preparerToile();
    }

    ngOnDestroy(): void {
        this.dessine = false;
    }

    @HostListener('document:keydown.escape')
    surEchap(): void {
        this.ferme.emit();
    }

    changerOnglet(valeur: 'tracer' | 'specimen' | 'importer'): void {
        this.onglet = valeur;
        this.erreur = '';
        if (valeur === 'tracer') {
            // La toile n'existe dans le DOM que sur cet onglet : il faut la
            // reconfigurer à chaque retour, sinon le contexte pointe sur un
            // élément détruit et le tracé ne s'affiche plus.
            setTimeout(() => this.preparerToile(), 0);
        }
    }

    // ── Toile ─────────────────────────────────────────────────────────────
    /**
     * La toile est dimensionnée en pixels réels d'écran (`devicePixelRatio`),
     * sinon le tracé sort crénelé sur les écrans à forte densité — et une
     * signature crénelée a l'air d'un faux.
     */
    private preparerToile(): void {
        const toile = this.toileRef?.nativeElement;
        if (!toile) return;

        const ratio = window.devicePixelRatio || 1;
        const rect = toile.getBoundingClientRect();
        toile.width = Math.max(1, Math.round(rect.width * ratio));
        toile.height = Math.max(1, Math.round(rect.height * ratio));

        const ctx = toile.getContext('2d');
        if (!ctx) return;
        ctx.scale(ratio, ratio);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#0F172A';
        this.ctx = ctx;
        this.vide = true;
    }

    private point(evenement: PointerEvent): { x: number; y: number } {
        const rect = this.toileRef.nativeElement.getBoundingClientRect();
        return {x: evenement.clientX - rect.left, y: evenement.clientY - rect.top};
    }

    commencer(evenement: PointerEvent): void {
        if (!this.ctx) return;
        evenement.preventDefault();
        this.toileRef.nativeElement.setPointerCapture(evenement.pointerId);
        this.dessine = true;
        this.dernier = this.point(evenement);
        // Un simple clic doit laisser un point : utile pour un paraphe.
        this.ctx.beginPath();
        this.ctx.arc(this.dernier.x, this.dernier.y, 1.2, 0, Math.PI * 2);
        this.ctx.fillStyle = '#0F172A';
        this.ctx.fill();
        this.vide = false;
    }

    tracer(evenement: PointerEvent): void {
        if (!this.dessine || !this.ctx || !this.dernier) return;
        evenement.preventDefault();
        const courant = this.point(evenement);
        this.ctx.beginPath();
        this.ctx.moveTo(this.dernier.x, this.dernier.y);
        this.ctx.lineTo(courant.x, courant.y);
        this.ctx.stroke();
        this.dernier = courant;
        this.vide = false;
    }

    terminer(evenement: PointerEvent): void {
        if (!this.dessine) return;
        this.dessine = false;
        this.dernier = null;
        try {
            this.toileRef.nativeElement.releasePointerCapture(evenement.pointerId);
        } catch {
            // Le pointeur a pu être relâché hors de la toile : sans intérêt.
        }
    }

    effacer(): void {
        const toile = this.toileRef?.nativeElement;
        if (!toile || !this.ctx) return;
        this.ctx.clearRect(0, 0, toile.width, toile.height);
        this.vide = true;
    }

    // ── Import d'une image ────────────────────────────────────────────────
    importer(evenement: Event): void {
        const entree = evenement.target as HTMLInputElement;
        const fichier = entree?.files?.[0];
        if (!fichier) return;
        this.erreur = '';

        if (!/^image\//.test(fichier.type)) {
            this.erreur = 'Choisissez une image (PNG ou JPEG).';
            return;
        }
        if (fichier.size > 4 * 1024 * 1024) {
            this.erreur = "L'image ne doit pas dépasser 4 Mo.";
            return;
        }

        const lecteur = new FileReader();
        lecteur.onload = () => {
            this.detourerFondBlanc(String(lecteur.result || ''))
                .then(resultat => {
                    this.importee = resultat;
                })
                .catch(() => {
                    this.erreur = "Cette image n'a pas pu être lue.";
                });
        };
        lecteur.readAsDataURL(fichier);
    }

    /**
     * Rend transparents les pixels clairs d'un scan.
     *
     * Une signature scannée arrive sur fond blanc : posée telle quelle dans le
     * cartouche, elle y colle un rectangle blanc qui masque le filet et le
     * texte. Le seuil est volontairement haut (235) pour ne pas manger le
     * tracé lui-même sur un scan un peu gris.
     */
    private detourerFondBlanc(dataUrl: string): Promise<string> {
        return new Promise((resoudre, rejeter) => {
            const image = new Image();
            image.onload = () => {
                const toile = document.createElement('canvas');
                toile.width = image.width;
                toile.height = image.height;
                const ctx = toile.getContext('2d');
                if (!ctx) {
                    rejeter(new Error('canvas'));
                    return;
                }
                ctx.drawImage(image, 0, 0);
                const donnees = ctx.getImageData(0, 0, toile.width, toile.height);
                const px = donnees.data;
                for (let i = 0; i < px.length; i += 4) {
                    if (px[i] > 235 && px[i + 1] > 235 && px[i + 2] > 235) px[i + 3] = 0;
                }
                ctx.putImageData(donnees, 0, 0);
                resoudre(this.detourer(toile));
            };
            image.onerror = () => rejeter(new Error('image'));
            image.src = dataUrl;
        });
    }

    // ── Détourage ─────────────────────────────────────────────────────────
    /**
     * Recadre sur le rectangle englobant les pixels non transparents, avec une
     * petite marge. C'est ce qui permet au cartouche d'afficher la signature à
     * sa taille utile quelle que soit la surface sur laquelle elle a été tracée.
     */
    private detourer(source: HTMLCanvasElement): string {
        const ctx = source.getContext('2d');
        if (!ctx) return source.toDataURL('image/png');

        const {width, height} = source;
        const px = ctx.getImageData(0, 0, width, height).data;

        let minX = width, minY = height, maxX = -1, maxY = -1;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if (px[(y * width + x) * 4 + 3] > 8) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < 0) return source.toDataURL('image/png');

        const marge = Math.round(Math.max(width, height) * 0.02);
        minX = Math.max(0, minX - marge);
        minY = Math.max(0, minY - marge);
        maxX = Math.min(width - 1, maxX + marge);
        maxY = Math.min(height - 1, maxY + marge);

        const coupe = document.createElement('canvas');
        coupe.width = maxX - minX + 1;
        coupe.height = maxY - minY + 1;
        coupe.getContext('2d')!.drawImage(
            source, minX, minY, coupe.width, coupe.height,
            0, 0, coupe.width, coupe.height
        );
        return coupe.toDataURL('image/png');
    }

    // ── Validation ────────────────────────────────────────────────────────
    get peutValider(): boolean {
        if (this.onglet === 'specimen') return !!this.specimen;
        if (this.onglet === 'importer') return !!this.importee;
        return !this.vide;
    }

    valider(): void {
        this.erreur = '';

        if (this.onglet === 'specimen') {
            if (!this.specimen) {
                this.erreur = "Aucun spécimen enregistré.";
                return;
            }
            this.valide.emit({trace: this.specimen, enregistrerSpecimen: false});
            return;
        }

        if (this.onglet === 'importer') {
            if (!this.importee) {
                this.erreur = 'Choisissez une image.';
                return;
            }
            this.valide.emit({trace: this.importee, enregistrerSpecimen: this.enregistrerSpecimen});
            return;
        }

        if (this.vide) {
            this.erreur = 'Tracez votre ' + this.intitule.toLowerCase() + ' avant de valider.';
            return;
        }
        this.valide.emit({
            trace: this.detourer(this.toileRef.nativeElement),
            enregistrerSpecimen: this.enregistrerSpecimen,
        });
    }
}
