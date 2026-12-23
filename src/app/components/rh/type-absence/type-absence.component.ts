import {AfterViewInit, Component, ElementRef, HostListener, OnInit, ViewChild} from '@angular/core';
import {CardComponent} from "../../../shared/components/ui/card/card.component";
import {CommonModule} from "@angular/common";
import {FormsModule} from "@angular/forms";
import {Authorization} from "../../../protect/authorization.service";
import {HttpService} from "../../../core/http.service";
import {environment} from "../../../../environments/environment";
import moment from "moment";
import {NzInputModule} from "ng-zorro-antd/input";
import {NzIconModule} from "ng-zorro-antd/icon";
import {NzTagModule} from "ng-zorro-antd/tag";
import {NzSelectModule} from "ng-zorro-antd/select";
import {NzTooltipDirective} from 'ng-zorro-antd/tooltip';
import {FeatherIconComponent} from "../../../shared/components/ui/feather-icon/feather-icon.component";
import {AddMaodalComponent} from "./add-maodal/add-maodal.component";


interface RowData {
    type_absence: string;
    lib_type_absence: string;
    dure_absence: string;
    created_at: string;
}


@Component({
    selector: 'app-type-absence',
    imports: [
        CommonModule,
        CardComponent,
        NzInputModule,
        NzIconModule,
        NzTagModule,
        NzSelectModule,
        NzTooltipDirective,
        FormsModule, FeatherIconComponent, AddMaodalComponent],
    templateUrl: './type-absence.component.html',
    styleUrl: './type-absence.component.scss',
})
export class TypeAbsenceComponent implements OnInit, AfterViewInit {
    dataSociete: any = [];
    dataLigne: any = [];
    private users: any = [];
    errorTexte: string = '';
    isloading: boolean = false;
    modalOpen: boolean = false;


    searchValue = '';

    // ── Données ──────────────────────────────────────────────

    filteredData: RowData[] = [];

    private dataBenef: any = [];


    private readonly OP_COLUMNS = [
        {header: 'Référence bancaire', field: 'reference_bancaire'},
        {header: 'Bénéficiaire', field: 'name_benef'},
        {header: 'Exercice', field: 'exo'},
        {header: 'Source financement', field: 'source_fin'},
        {header: 'Type OP', field: 'type_op'},
        {header: 'Mode règlement', field: 'mode_reg'},
        {header: 'Montant dépense', field: 'depense_op'},
        {header: 'Date opération', field: 'date_op'},
        {header: 'Libellé', field: 'libelle_op'},
    ];
    // ══ Pagination ══════════════════════════════════════════════════════
    // Côté client : l'API renvoie la liste entière des types d'absence, qui
    // tient en mémoire. La présentation reste celle de `mes-documents`, pour
    // que les deux écrans se manipulent pareil.
    pageIndex = 1;
    pageSize = 10;
    readonly taillesPage = [10, 20, 50, 100];

    /**
     * Les lignes de la page courante.
     *
     * Un CHAMP, jamais un getter : un getter recréerait le tableau à chaque
     * détection de changement, Angular reconstruirait les lignes et les clics
     * sur les boutons d'action se perdraient.
     */
    rowsPage: RowData[] = [];

    get total(): number {
        return this.filteredData.length;
    }

    get nbPages(): number {
        return Math.max(1, Math.ceil(this.total / Math.max(this.pageSize, 1)));
    }

    private majPage(): void {
        const pages = this.nbPages;
        if (this.pageIndex > pages) {
            this.pageIndex = pages;
        }
        const debut = (this.pageIndex - 1) * this.pageSize;
        this.rowsPage = this.filteredData.slice(debut, debut + this.pageSize);
        setTimeout(() => this.syncHScroll());
    }

    allerPage(page: number): void {
        const cible = Math.min(Math.max(page || 1, 1), this.nbPages);
        if (cible === this.pageIndex) {
            return;
        }
        this.pageIndex = cible;
        this.majPage();
    }

    changerTaille(taille: number): void {
        if (!taille || taille === this.pageSize) {
            return;
        }
        this.pageSize = taille;
        this.pageIndex = 1;
        this.majPage();
    }

    // ══ Ascenseur horizontal personnalisé ═══════════════════════════════
    // La barre native est masquée par la feuille de style : celle-ci reste
    // visible en permanence, sinon on ne devine pas qu'il reste des colonnes
    // à droite. Même implémentation que `mes-documents`.
    @ViewChild('tableWrap') tableWrap?: ElementRef<HTMLDivElement>;
    @ViewChild('hBar') hBar?: ElementRef<HTMLDivElement>;
    hScrollVisible = false;
    hScrollMore = false;
    thumbWidth = 0;
    thumbLeft = 0;
    private dragging = false;
    private dragStartX = 0;
    private dragStartScroll = 0;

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

    constructor(private autor: Authorization, private httService: HttpService) {

    }


    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.showTypeAbsence(this.users?.datasociete?.uid);
    }


    // ── Recherche globale ─────────────────────────────────────
    onSearch(value: string): void {
        const val = value.trim().toLowerCase();
        this.filteredData = val
            ? this.dataBenef.filter((row: any) =>
                Object.values(row).some(v => String(v).toLowerCase().includes(val))
            )
            : [...this.dataBenef];
        this.pageIndex = 1;
        this.majPage();
    }

    showTypeAbsence(idsociete: string = '') {
        this.isloading = true;
        this.dataBenef = [];
        this.filteredData = [];
        this.httService.getData(`${environment.api_url}auth/:save-type-absence?idsociete=${idsociete}`, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                console.log("res.body directe ===", res.body);
                if (res.body.status) {

                    this.dataBenef = res.body.data.map((e: any) => {
                        return {
                            ...e,
                            reference: e?.operation?.reference,
                            created_at: moment(e?.created_at).format('DD/MM/YYYY')
                        }
                    });
                    this.filteredData = [...this.dataBenef];
                    this.pageIndex = 1;
                    this.majPage();

                    console.log("this.filteredData=======", this.filteredData)
                }
            })
            .catch((err) => {
                this.isloading = false;
            });

    }

    handleAction(value: any) {
    }

    openModal(e?: any) {
        this.modalOpen = true;
        this.dataLigne = e || {};
    }

    handleModal(value: boolean) {
        if (value) {
            this.showTypeAbsence(this.users?.datasociete?.uid);
        }
        this.modalOpen = false;
    }
}