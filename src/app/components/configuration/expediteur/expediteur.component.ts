import {AfterViewInit, Component, ElementRef, HostListener, OnInit, ViewChild} from '@angular/core';
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {DomSanitizer, SafeHtml} from "@angular/platform-browser";
import {NzTooltipDirective} from "ng-zorro-antd/tooltip";
import Swal from "sweetalert2";
import moment from "moment";

import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import {ExpediteurModalComponent} from "./expediteur-modal/expediteur-modal.component";

/** Un expéditeur, tel que l'écran l'affiche. */
interface RowData {
    uid: string;
    nom_expediteur: string;
    email_expediteur: string;
    contact_expediteur: string;
    created_at: string;
    _processing?: boolean;
}

/**
 * ══ EXPÉDITEURS DES COURRIERS ═══════════════════════════════════════════════
 *
 * Référentiel des émetteurs de courrier, rattaché à la société.
 * Une seule route d'API pour les quatre gestes :
 *   - GET  `api/:expediteur-save?idsociete=&idexpediteur=` : la liste ;
 *   - POST `api/:expediteur-save` avec `action` 1 (créer), 2 (modifier),
 *     3 (supprimer).
 * Seul le nom est obligatoire ; le courriel et le contact sont facultatifs.
 */
@Component({
    selector: 'app-expediteur',
    imports: [
        CommonModule,
        FormsModule,
        CardComponent,
        FeatherIconComponent,
        NzTooltipDirective,
        ExpediteurModalComponent,
    ],
    templateUrl: './expediteur.component.html',
    styleUrl: './expediteur.component.scss',
})
export class ExpediteurComponent implements OnInit, AfterViewInit {

    private users: any = [];
    isloading = false;
    modalOpen = false;
    dataLigne: any = {};

    searchValue = '';

    // ── Données ──────────────────────────────────────────────
    filteredData: RowData[] = [];
    private dataBenef: RowData[] = [];

    // ── Tri (clic sur l'entête) ──────────────────────────────
    sortKey = '';
    sortOrder: 'asc' | 'desc' | '' = '';

    // ── Pagination (la liste est chargée en une fois) ────────
    pageIndex = 1;
    pageSize = 10;
    readonly taillesPage = [10, 20, 50, 100];

    // ── Ascenseur horizontal dessiné ─────────────────────────
    @ViewChild('tableWrap') tableWrap?: ElementRef<HTMLDivElement>;
    @ViewChild('hBar') hBar?: ElementRef<HTMLDivElement>;
    hScrollVisible = false;
    hScrollMore = false;
    thumbWidth = 0;
    thumbLeft = 0;
    private dragging = false;
    private dragStartX = 0;
    private dragStartScroll = 0;

    constructor(private autor: Authorization,
                private httService: HttpService,
                private sanitizer: DomSanitizer) {
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.loadData();
    }

    // ── Chargement ───────────────────────────────────────────

    loadData(): void {
        this.isloading = true;
        this.dataBenef = [];
        this.filteredData = [];

        const idsociete = this.users?.datasociete?.uid || '';
        this.httService.getData(
            `${environment.api_url}api/:expediteur-save?idsociete=${idsociete}&idexpediteur=`,
            false,
            this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.isloading = false;
                if (res?.body?.status || res?.body?.success) {
                    // Selon le cas, la liste est a la racine de `data`, dans
                    // `data.data`, ou seule quand il n'y a qu'un expediteur.
                    const brut = res.body.data;
                    const liste = Array.isArray(brut) ? brut
                        : (Array.isArray(brut?.data) ? brut.data : (brut ? [brut] : []));
                    this.dataBenef = liste.map((e: any) => this.mapLigne(e));
                    this.filteredData = [...this.dataBenef];
                    this.applySort();
                    this.pageIndex = 1;
                    setTimeout(() => this.syncHScroll());
                }
            })
            .catch(() => {
                this.isloading = false;
            });
    }

    /**
     * Le serveur n'ayant pas une forme unique d'un référentiel à l'autre, chaque
     * champ est lu dans plusieurs emplacements possibles plutôt que de supposer
     * un seul nom.
     */
    private mapLigne(e: any): RowData {
        return {
            ...e,
            uid: e?.uid || e?.id || e?.idexpediteur || '',
            nom_expediteur: e?.nom_expediteur || e?.nom || e?.libelle || '',
            email_expediteur: e?.email_expediteur || e?.email || '',
            contact_expediteur: e?.contact_expediteur || e?.contact || e?.telephone || '',
            created_at: e?.created_at ? moment(e.created_at).format('DD/MM/YYYY') : '',
            _processing: false,
        } as RowData;
    }

    // ── Recherche globale ────────────────────────────────────
    onSearch(value: string): void {
        const val = (value || '').trim().toLowerCase();
        this.filteredData = val
            ? this.dataBenef.filter((row: any) =>
                Object.values(row).some(v => String(v).toLowerCase().includes(val)))
            : [...this.dataBenef];
        this.applySort();
        this.pageIndex = 1;   // une nouvelle recherche repart de la première page
        setTimeout(() => this.syncHScroll());
    }

    // ── Tri par colonne : asc -> desc -> aucun ───────────────
    sortBy(key: string): void {
        if (this.sortKey !== key) {
            this.sortKey = key;
            this.sortOrder = 'asc';
        } else if (this.sortOrder === 'asc') {
            this.sortOrder = 'desc';
        } else {
            this.sortKey = '';
            this.sortOrder = '';
            this.onSearch(this.searchValue);   // retour à l'ordre initial
            return;
        }
        this.applySort();
    }

    private applySort(): void {
        if (!this.sortKey || !this.sortOrder) return;
        const key = this.sortKey;
        const dir = this.sortOrder === 'desc' ? -1 : 1;
        this.filteredData = [...this.filteredData].sort((a: any, b: any) =>
            String(a?.[key] ?? '').localeCompare(String(b?.[key] ?? '')) * dir);
    }

    // ── Surlignage des occurrences recherchées ───────────────
    highlightMatch(text: string, search: string): SafeHtml {
        if (!search || !text) return text;
        const regex = new RegExp(`(${search})`, 'gi');
        const highlighted = text.replace(
            regex,
            '<mark style="background:#FEF08A;color:#713F12;border-radius:2px;padding:0 2px">$1</mark>'
        );
        return this.sanitizer.bypassSecurityTrustHtml(highlighted);
    }

    // ── Pagination ───────────────────────────────────────────

    get nbPages(): number {
        return Math.max(1, Math.ceil(this.filteredData.length / this.pageSize));
    }

    get rowsPage(): RowData[] {
        const debut = (this.pageIndex - 1) * this.pageSize;
        return this.filteredData.slice(debut, debut + this.pageSize);
    }

    allerPage(page: number): void {
        const cible = Math.min(Math.max(page, 1), this.nbPages);
        if (cible === this.pageIndex) return;
        this.pageIndex = cible;
        setTimeout(() => this.syncHScroll());
    }

    changerTaille(taille: number): void {
        if (!taille || taille === this.pageSize) return;
        this.pageSize = taille;
        this.pageIndex = 1;
        setTimeout(() => this.syncHScroll());
    }

    getInitials(nom: string): string {
        if (!nom?.trim()) return '?';
        const parts = nom.trim().split(/\s+/);
        return parts.length >= 2
            ? (parts[0][0] + parts[1][0]).toUpperCase()
            : parts[0][0].toUpperCase();
    }

    // ══ Ascenseur horizontal personnalisé ═══════════════════════════════
    ngAfterViewInit(): void {
        setTimeout(() => this.syncHScroll());
    }

    @HostListener('window:resize')
    syncHScroll(): void {
        const el = this.tableWrap?.nativeElement;
        if (!el) return;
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
        if (!el || !bar) return;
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
        if (!this.dragging) return;
        const el = this.tableWrap?.nativeElement;
        const bar = this.hBar?.nativeElement;
        if (!el || !bar) return;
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

    // ── Actions ──────────────────────────────────────────────

    openModal(row?: any): void {
        this.dataLigne = row || {};
        this.modalOpen = true;
    }

    handleModal(rafraichir: boolean): void {
        this.modalOpen = false;
        this.dataLigne = {};
        if (rafraichir) this.loadData();
    }

    supprimer(row: RowData): void {
        if (row._processing) return;
        Swal.fire({
            title: "Supprimer l'expéditeur",
            html: `<strong>${row.nom_expediteur}</strong> sera définitivement supprimé de la liste des expéditeurs.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Oui, supprimer',
            cancelButtonText: 'Annuler',
            confirmButtonColor: '#dc2626',
            cancelButtonColor: '#94a3b8',
            reverseButtons: true,
        }).then(result => {
            if (!result.isConfirmed) return;

            row._processing = true;
            this.httService.postData(
                `${environment.api_url}api/:expediteur-save`,
                {
                    action: 3,
                    idexpediteur: row.uid,
                    idsociete: this.users?.datasociete?.uid ?? '',
                    nom_expediteur: row.nom_expediteur,
                },
                this.users?.access_token || ''
            ).toPromise()
                .then((res: any) => {
                    row._processing = false;
                    if (res?.body?.status || res?.body?.success) {
                        Swal.fire({
                            title: res?.body?.message || 'Expéditeur supprimé',
                            icon: 'success',
                            confirmButtonText: 'OK',
                            confirmButtonColor: '#16a34a',
                        });
                        this.loadData();
                    } else {
                        Swal.fire({
                            title: 'Erreur',
                            text: res?.body?.message || 'Une erreur est survenue.',
                            icon: 'error',
                            confirmButtonText: 'OK',
                            confirmButtonColor: '#dc2626',
                        });
                    }
                })
                .catch((err: any) => {
                    row._processing = false;
                    Swal.fire({
                        title: 'Erreur',
                        text: err?.error?.err?.message || 'Erreur de connexion au serveur.',
                        icon: 'error',
                        confirmButtonText: 'OK',
                        confirmButtonColor: '#dc2626',
                    });
                });
        });
    }
}
