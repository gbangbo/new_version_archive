import {AfterViewInit, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild} from '@angular/core';
import * as XLSX from 'xlsx';
import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import {NzTooltipDirective} from "ng-zorro-antd/tooltip";
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import moment from "moment";
import {Router} from "@angular/router";
import {DocActionMenuComponent} from "../../../shared/components/ui/doc-action-menu/doc-action-menu.component";
import {LayoutService} from "../../../shared/services/layout.service";

@Component({
    selector: 'app-mes-documents',
    imports: [
        CommonModule,
        FormsModule,
        CardComponent,
        NzTooltipDirective,
        FeatherIconComponent,
        DocActionMenuComponent],
    providers: [],
    templateUrl: './mes-documents.component.html',
    styleUrl: './mes-documents.component.scss',
})
export class MesDocumentsComponent implements OnInit, AfterViewInit, OnDestroy {
    dataSociete: any = [];

    private users: any = [];
    isloading: boolean = false;
    modalOpen: boolean = false;
    dataOneLigne: any = {};

    searchValue = '';

    // ── Données ──────────────────────────────────────────────

    filteredData: any[] = [];

    // ── Pagination servie par l'API ──────────────────────────────────
    // `api/:savedocuments` renvoie count / current_page / page_size /
    // total_pages et accepte `page` + `page_size` (100 au maximum).
    pageIndex = 1;
    pageSize = 10;
    total = 0;
    totalPages = 1;
    readonly taillesPage = [10, 20, 50, 100];
    /** Plafond impose par l'API sur `page_size`. */
    private readonly PAGE_SIZE_MAX = 100;
    /** Lignes de la page courante, filtrees par la recherche. */
    rowsPage: any[] = [];
    isExporting = false;

    // ── Ascenseur horizontal dessiné (les barres natives sont masquées sur iOS) ──
    @ViewChild('tableWrap') tableWrap?: ElementRef<HTMLDivElement>;
    @ViewChild('hBar') hBar?: ElementRef<HTMLDivElement>;
    hScrollVisible = false;
    hScrollMore = false;
    thumbWidth = 0;
    thumbLeft = 0;
    private dragging = false;
    private dragStartX = 0;
    private dragStartScroll = 0;

    private dataBenef: any = [];

    /** Etat de la barre laterale avant d'entrer ici, rendu en sortant. */
    private sidebarAvant: boolean = true;

    constructor(private autor: Authorization,
                private httService: HttpService,
                private router: Router,
                private layoutService: LayoutService) {

    }


    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});

        /* Meme repli que « Ajouter un document » : le tableau est large, la
           barre laterale est repliee le temps de l'ecran. Le drapeau est pose
           tout de suite, le changement visible attend le tour de boucle
           suivant (closeSidebar est lie dans le gabarit du parent : NG0100). */
        this.sidebarAvant = this.layoutService.closeSidebar;
        this.layoutService.replierForce = true;
        setTimeout(() => this.layoutService.closeSidebar = true);

        this.users = this.autor.getInfosUsers();
        this.chargerPage();
    }

    ngOnDestroy(): void {
        // La barre laterale revient telle qu'elle etait avant d'entrer ici
        this.layoutService.replierForce = false;
        this.layoutService.closeSidebar = window.innerWidth < 1200 ? true : this.sidebarAvant;
    }

    /**
     * Recherche : l'API ne propose pas de filtre plein texte sur cette liste,
     * le filtre ne porte donc que sur la page affichée.
     */
    onSearch(value: string): void {
        this.appliquerRecherche();
        setTimeout(() => this.syncHScroll());
    }

    private appliquerRecherche(): void {
        const val = (this.searchValue || '').trim().toLowerCase();
        this.rowsPage = val
            ? this.filteredData.filter((row: any) =>
                Object.values(row).some(v => String(v).toLowerCase().includes(val))
            )
            : [...this.filteredData];
    }

    // ── Rechargement après suppression d'un document ──────────
    onDocDeleted(): void {
        this.chargerPage();
    }

    /** URL d'une page de la liste (mêmes filtres, pagination explicite). */
    private buildUrl(page: number, pageSize: number): string {
        const idsociete = this.users?.datasociete?.uid || this.users?.uidsociete || '';
        const iduser_save = this.users?.uid || '';
        return `${environment.api_url}api/:savedocuments`
            + `?idsociete=${idsociete}&iduser_save=${iduser_save}`
            + `&page=${page}&page_size=${pageSize}`;
    }

    /** Met une ligne de l'API au format du tableau. */
    private mapRow(e: any): any {
        return {
            ...e,
            libelle_type_docs: e?.datatype_document?.[0]?.libelle_type_docs || '',
            code_boites: e?.databoites?.code_boites || '',
            libelle_service: e?.dataservices?.[0]?.libelle || e?.dataservice?.libelle || '',
            date_docs: e?.date_docs ? moment(e.date_docs).format('DD/MM/YYYY') : '',
        };
    }

    /** Charge la page courante depuis le serveur. */
    chargerPage(): void {
        this.isloading = true;
        this.httService.getData(this.buildUrl(this.pageIndex, this.pageSize), false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                const body = res?.body || {};
                if (!(body.status || body.success)) {
                    this.dataBenef = [];
                    this.filteredData = [];
                    this.rowsPage = [];
                    this.total = 0;
                    this.totalPages = 1;
                    return;
                }

                const lignes = (body.data || []).map((e: any) => this.mapRow(e));
                this.dataBenef = lignes;
                this.filteredData = lignes;

                // L'enveloppe de cet endpoint : count / current_page / total_pages.
                this.total = Number(body.count ?? body.total ?? lignes.length) || 0;
                this.pageIndex = Number(body.current_page ?? body.page ?? this.pageIndex) || 1;
                this.totalPages = Number(body.total_pages)
                    || Math.max(1, Math.ceil(this.total / Math.max(this.pageSize, 1)));

                this.appliquerRecherche();
                setTimeout(() => this.syncHScroll());
            })
            .catch(() => {
                this.isloading = false;
                this.dataBenef = [];
                this.filteredData = [];
                this.rowsPage = [];
                this.total = 0;
                this.totalPages = 1;
            });
    }


    openModal(row?: any) {
        this.router.navigate(['/documents/creer-un-document']);
    }

    // ── Pagination (pilotee par le serveur) ───────────────────
    get nbPages(): number {
        return Math.max(1, this.totalPages || 1);
    }

    allerPage(page: number): void {
        const cible = Math.min(Math.max(page || 1, 1), this.nbPages);
        if (cible === this.pageIndex) return;
        this.pageIndex = cible;
        this.chargerPage();
    }

    changerTaille(taille: number): void {
        if (!taille || taille === this.pageSize) return;
        this.pageSize = Math.min(taille, this.PAGE_SIZE_MAX);
        this.pageIndex = 1;
        this.chargerPage();
    }


    /**
     * L'export porte sur la liste entiere, pas sur la seule page affichee :
     * `page_size` etant plafonne a 100 par l'API, on parcourt les pages.
     */
    private async chargerToutesLesLignes(): Promise<any[]> {
        const taille = this.PAGE_SIZE_MAX;
        const pages = Math.max(1, Math.ceil((this.total || this.filteredData.length) / taille));
        const tout: any[] = [];
        for (let page = 1; page <= pages; page++) {
            try {
                const res: any = await this.httService
                    .getData(this.buildUrl(page, taille), false, this.users?.access_token || '')
                    .toPromise();
                const body = res?.body || {};
                if (!(body.status || body.success)) break;
                tout.push(...(body.data || []).map((e: any) => this.mapRow(e)));
                if (!(body.data || []).length) break;
            } catch {
                break;
            }
        }
        return tout.length ? tout : [...this.filteredData];
    }

    async exportExcel(): Promise<void> {
        if (this.isExporting) return;
        this.isExporting = true;
        const lignes = await this.chargerToutesLesLignes();
        this.isExporting = false;
        if (lignes.length) {
            this.exportToExcel(lignes);
        }
    }

    exportToExcel(filteredData: any) {
        // Les colonnes exportées suivent celles du tableau.
        const rows = filteredData.map((row: any) => ({
            'Numéro doc.': row.code_docs || '',
            'Objet': row.lib_docs || '',
            'Type doc.': row.libelle_type_docs || '',
            'Date': row.date_docs || '',
            'Position': row.code_boites || '',
            'Service': row.libelle_service || '',
        }));

        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Liste des documents');

        const colWidths = Object.keys(rows[0] || {}).map(key => ({
            wch: Math.max(key.length, ...rows.map((r: any) => String(r[key] || '').length)) + 2
        }));
        ws['!cols'] = colWidths;

        const fileName = `documents_${moment().format('YYYYMMDD_HHmmss')}.xlsx`;
        XLSX.writeFile(wb, fileName);
    }

    // ══ Ascenseur horizontal personnalisé ═══════════════════════════════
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
        const maxScroll = el.scrollWidth - el.clientWidth;
        const rect = bar.getBoundingClientRect();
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
