import {AfterViewInit, Directive, ElementRef, HostListener, inject, ViewChild} from '@angular/core';
import {DomSanitizer, SafeHtml} from '@angular/platform-browser';

/**
 * Socle commun aux listes du module « Gestion des notifications » :
 * recherche, tri au clic sur l'entête, pagination locale et ascenseur
 * horizontal dessiné — exactement le gabarit « tree-table » des autres
 * écrans, mais écrit une seule fois au lieu d'être recopié par écran.
 *
 * Les composants concrets n'ont plus qu'à charger leurs données et appeler
 * `poserDonnees()`.
 */
@Directive()
export abstract class ListeBase implements AfterViewInit {

    protected sanitizer = inject(DomSanitizer);

    isloading: boolean = false;
    searchValue = '';

    /** Toutes les lignes reçues du serveur. */
    protected donnees: any[] = [];
    /** Lignes après recherche et tri. */
    filteredData: any[] = [];
    /** Lignes réellement affichées (page courante). */
    rowsPage: any[] = [];

    // ── Tri ──────────────────────────────────────────────────
    sortKey: string = '';
    sortOrder: 'asc' | 'desc' | '' = '';

    // ── Pagination (la liste arrive en une fois) ──────────────
    pageIndex = 1;
    pageSize = 10;
    readonly taillesPage = [10, 20, 50, 100];

    // ── Ascenseur horizontal dessiné (barres natives masquées) ──
    @ViewChild('tableWrap') tableWrap?: ElementRef<HTMLDivElement>;
    @ViewChild('hBar') hBar?: ElementRef<HTMLDivElement>;
    hScrollVisible = false;
    hScrollMore = false;
    thumbWidth = 0;
    thumbLeft = 0;
    private dragging = false;
    private dragStartX = 0;
    private dragStartScroll = 0;

    /** Remplace le contenu de la liste et repart de la première page. */
    protected poserDonnees(lignes: any[]): void {
        this.donnees = lignes || [];
        this.pageIndex = 1;
        this.appliquerFiltre();
    }

    onSearch(_value?: string): void {
        this.pageIndex = 1;
        this.appliquerFiltre();
    }

    protected appliquerFiltre(): void {
        const val = (this.searchValue || '').trim().toLowerCase();
        this.filteredData = val
            ? this.donnees.filter((row: any) =>
                Object.values(row).some(v => String(v).toLowerCase().includes(val)))
            : [...this.donnees];
        this.appliquerTri();
        this.decouperPage();
        setTimeout(() => this.syncHScroll());
    }

    // ── Tri par colonne : asc -> desc -> aucun ────────────────
    sortBy(key: string): void {
        if (this.sortKey !== key) {
            this.sortKey = key;
            this.sortOrder = 'asc';
        } else if (this.sortOrder === 'asc') {
            this.sortOrder = 'desc';
        } else {
            this.sortKey = '';
            this.sortOrder = '';
        }
        this.appliquerFiltre();
    }

    private appliquerTri(): void {
        if (!this.sortKey || !this.sortOrder) {
            return;
        }
        const key = this.sortKey;
        const dir = this.sortOrder === 'desc' ? -1 : 1;
        this.filteredData = [...this.filteredData].sort((a: any, b: any) =>
            String(a?.[key] ?? '').localeCompare(String(b?.[key] ?? '')) * dir);
    }

    /** Surlignage des occurrences recherchées. */
    highlightMatch(text: string, search: string): SafeHtml {
        if (!search || !text) return text;
        const regex = new RegExp(`(${search})`, 'gi');
        const highlighted = String(text).replace(
            regex,
            '<mark style="background:#FEF08A;color:#713F12;border-radius:2px;padding:0 2px">$1</mark>');
        return this.sanitizer.bypassSecurityTrustHtml(highlighted);
    }

    // ── Pagination ───────────────────────────────────────────
    get nbPages(): number {
        return Math.max(1, Math.ceil(this.filteredData.length / this.pageSize));
    }

    /* `rowsPage` est un champ et non un getter : un getter recrée le tableau
       à chaque détection de changement, ce qui rend les boutons des lignes
       difficiles à cliquer. */
    private decouperPage(): void {
        const debut = (this.pageIndex - 1) * this.pageSize;
        this.rowsPage = this.filteredData.slice(debut, debut + this.pageSize);
    }

    allerPage(page: number): void {
        const cible = Math.min(Math.max(page || 1, 1), this.nbPages);
        if (cible === this.pageIndex) return;
        this.pageIndex = cible;
        this.decouperPage();
        setTimeout(() => this.syncHScroll());
    }

    changerTaille(taille: number): void {
        if (!taille || taille === this.pageSize) return;
        this.pageSize = taille;
        this.pageIndex = 1;
        this.decouperPage();
        setTimeout(() => this.syncHScroll());
    }

    // ══ Ascenseur horizontal personnalisé ════════════════════
    ngAfterViewInit(): void {
        setTimeout(() => this.syncHScroll());
    }

    @HostListener('window:resize')
    syncHScroll(): void {
        const el = this.tableWrap?.nativeElement;
        if (!el) {
            return;
        }
        const maxScroll = el.scrollWidth - el.clientWidth;
        this.hScrollVisible = maxScroll > 2;
        this.hScrollMore = el.scrollLeft < maxScroll - 2;

        const barEl = this.hBar?.nativeElement;
        if (this.hScrollVisible && !barEl) {
            // la barre vient d'apparaître : on recalcule une fois qu'elle est rendue
            setTimeout(() => this.syncHScroll());
        }

        const track = barEl?.clientWidth || el.clientWidth;
        this.thumbWidth = Math.max(40, Math.round(track * (el.clientWidth / el.scrollWidth)));
        const maxX = track - this.thumbWidth;
        this.thumbLeft = maxScroll > 0 ? Math.round((el.scrollLeft / maxScroll) * maxX) : 0;
    }

    onBarPointerDown(ev: PointerEvent): void {
        const el = this.tableWrap?.nativeElement;
        const bar = this.hBar?.nativeElement;
        if (!el || !bar) {
            return;
        }
        const rect = bar.getBoundingClientRect();
        const maxScroll = el.scrollWidth - el.clientWidth;
        const maxX = rect.width - this.thumbWidth;
        const pointerX = ev.clientX - rect.left;

        // clic hors du pouce : on saute directement à cette position
        if (pointerX < this.thumbLeft || pointerX > this.thumbLeft + this.thumbWidth) {
            const x = Math.min(Math.max(pointerX - this.thumbWidth / 2, 0), maxX);
            el.scrollLeft = maxX > 0 ? (x / maxX) * maxScroll : 0;
        }

        this.dragging = true;
        this.dragStartX = ev.clientX;
        this.dragStartScroll = el.scrollLeft;
        bar.setPointerCapture(ev.pointerId);
        ev.preventDefault();
        this.syncHScroll();
    }

    @HostListener('document:pointermove', ['$event'])
    onBarPointerMove(ev: PointerEvent): void {
        if (!this.dragging) {
            return;
        }
        const el = this.tableWrap?.nativeElement;
        const bar = this.hBar?.nativeElement;
        if (!el || !bar) {
            return;
        }
        const maxScroll = el.scrollWidth - el.clientWidth;
        const maxX = bar.clientWidth - this.thumbWidth;
        const dx = ev.clientX - this.dragStartX;
        el.scrollLeft = this.dragStartScroll + (maxX > 0 ? dx * (maxScroll / maxX) : 0);
    }

    @HostListener('document:pointerup')
    @HostListener('document:pointercancel')
    onBarPointerUp(): void {
        this.dragging = false;
    }
}
