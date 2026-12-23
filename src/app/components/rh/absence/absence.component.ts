import {AfterViewInit, Component, ElementRef, HostListener, OnInit, ViewChild} from '@angular/core';
import * as XLSX from 'xlsx';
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
import {AddModalComponent} from "./add-modal/add-modal.component";
import {DetailModalComponent} from "./detail-modal/detail-modal.component";


interface RowData {
    type_absence: string;
    periode: string;
    motif_absence: string;
    libcolor: string;
    color: string;
    nbreJourRestant: string;
    lib_agent_absence: string;
    lib_agent_remplacant: string;
    statut_absence: string;
    statut_absence_lib: string;
    statut_absence_color: string;
    isEnable: boolean;
    // Vide quand la ligne est modifiable ; sinon la phrase à montrer dans l'infobulle.
    raisonBlocage: string;
    modifiable: boolean;
    // Vrai quand le motif dépasse les deux lignes affichées : le bouton « Détail » apparaît.
    motifTronque: boolean;
    // État du décompte, qui donne sa couleur à la pastille des jours restants.
    joursEtat: 'inconnu' | 'termine' | 'urgent' | 'normal';
}


@Component({
    selector: 'app-absence',
    imports: [
        CommonModule,
        CardComponent,
        NzInputModule,
        NzIconModule,
        NzTagModule,
        NzSelectModule,
        NzTooltipDirective,
        FormsModule, FeatherIconComponent, AddModalComponent, DetailModalComponent],
    templateUrl: './absence.component.html',
    styleUrl: './absence.component.scss',
})
export class AbsenceComponent implements OnInit, AfterViewInit {
    dataSociete: any = [];
    dataLigne: any = [];
    private users: any = [];
    errorTexte: string = '';
    isloading: boolean = false;
    modalOpen: boolean = false;


    searchValue = '';

    // Popup de détail (lecture seule), ouvert depuis un motif tronqué.
    detailOpen: boolean = false;
    detailLigne: any = {};

    /**
     * Au-delà de ce nombre de caractères, le motif ne tient plus dans les deux
     * lignes affichées par la cellule (colonne de 190 px, police 12 px).
     * C'est une approximation volontaire : mesurer chaque cellule imposerait un
     * ResizeObserver par ligne pour un bouton qui ne gêne pas s'il apparaît tôt.
     */
    private static readonly MOTIF_DEUX_LIGNES = 55;

    /** En deçà de ce nombre de jours restants, la pastille passe en orange. */
    private static readonly JOURS_URGENCE = 3;

    ouvrirDetail(row: any) {
        this.detailLigne = row || {};
        this.detailOpen = true;
    }

    fermerDetail() {
        this.detailOpen = false;
        this.detailLigne = {};
    }

    // ── Statut d'absence (0=En cours, 1=Validé, 2=Terminé, 3=Annulé) ──
    statutMap: { [key: string]: { lib: string; color: string } } = {
        '0': {lib: 'En cours', color: '#faad14'},
        '1': {lib: 'Validé', color: '#87d068'},
        '2': {lib: 'Terminé', color: '#108ee9'},
        '3': {lib: 'Annulé', color: '#f50'},
    };

    getStatutLib(statut: any): string {
        return this.statutMap[String(statut)]?.lib ?? '—';
    }

    getStatutColor(statut: any): string {
        return this.statutMap[String(statut)]?.color ?? 'default';
    }

    /**
     * Phrase expliquant pourquoi une absence ne peut plus être modifiée,
     * chaîne vide si elle le peut encore. Seul le statut « En cours » autorise
     * la reprise : une demande validée engage le remplaçant et le décompte.
     */
    raisonNonModifiable(statut: any, periodeEchue: boolean): string {
        switch (String(statut)) {
            case '1':
                return "Absence validée : elle ne peut plus être modifiée.";
            case '2':
                return "Absence terminée : elle ne peut plus être modifiée.";
            case '3':
                return "Absence annulée : elle ne peut plus être modifiée.";
        }
        return periodeEchue ? "Période échue : l'absence ne peut plus être modifiée." : '';
    }

    // ── Données ──────────────────────────────────────────────

    filteredData: RowData[] = [];

    // ── Fonctions de tri ──────────────────────────────────────
    private dataBenef: any = [];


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
        this.showAutoAbs(this.users?.datasociete?.uid, '', '', '', '', '');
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


    showAutoAbs(idsociete: string = '', idautorisation_absence: string = '', idtype_absence: string = '', idagent_en_absence: string = '', statut_absence: string = '', actifs_only: string = '') {
        this.isloading = true;
        this.dataBenef = [];
        this.filteredData = [];
        this.httService.getData(`${environment.api_url}auth/:save-autorisation-absence?idsociete=${idsociete}&idautorisation_absence=${idautorisation_absence}&idtype_absence=${idtype_absence}&idagent_en_absence=${idagent_en_absence}&statut_absence=${statut_absence}&actifs_only=${actifs_only}`, false, this.users?.access_token || '')
            .toPromise()
            .then((res: any) => {
                this.isloading = false;
                console.log("save-autorisation-absence ===", res.body);
                if (res.body.status) {

                    this.dataBenef = res.body.data.map((e: any) => {
                        // `date_fin` n'est plus obligatoire : sans elle, pas de période
                        // fermée ni de décompte — `moment(null)` donnerait « Invalid date ».
                        const debut = moment(e?.date_debut);
                        const fin = e?.date_fin ? moment(e.date_fin) : null;
                        const reprise = e?.date_reprise ? moment(e.date_reprise) : null;

                        const nbreJourRestant = fin ? fin.diff(debut, 'days') + 1 : null;
                        // Une demande n'est modifiable qu'en cours d'instruction :
                        // validée, terminée ou annulée, elle est figée.
                        const raisonBlocage = this.raisonNonModifiable(
                            e?.statut_absence, nbreJourRestant !== null && nbreJourRestant <= 0);
                        return {
                            ...e,
                            type_absence: e?.datatype_absence?.type_absence,
                            lib_agent_absence: `${e?.data_agent_absence?.datapersonnel?.nom} ${e?.data_agent_absence?.datapersonnel?.prenom || ''}`,
                            lib_agent_remplacant: `${e?.data_remplacant_absence?.datapersonnel?.nom} ${e?.data_remplacant_absence?.datapersonnel?.prenom || ''}`,
                            date_debut: debut.isValid() ? debut.format('DD-MM-YYYY') : '',
                            date_fin: fin ? fin.format('DD-MM-YYYY') : '',
                            date_reprise: reprise ? reprise.format('DD-MM-YYYY') : '',
                            periode: fin
                                ? `${debut.format('DD-MM-YYYY')} au ${fin.format('DD-MM-YYYY')}`
                                : `à partir du ${debut.format('DD-MM-YYYY')}`,
                            // Libellé court : la colonne est étroite, et son en-tête
                            // (« Jours restants ») dit déjà de quoi il s'agit.
                            nbreJourRestant: nbreJourRestant === null
                                ? 'Non fixée'
                                : `${nbreJourRestant < 0 ? 'Terminé' : nbreJourRestant} jour${nbreJourRestant > 1 ? 's' : ''}`,
                            statut_absence_lib: this.getStatutLib(e?.statut_absence),
                            statut_absence_color: this.getStatutColor(e?.statut_absence),
                            color: 'rgb(169 172 167)',
                            // color: nbreJourRestant <= 0 ? '#f50' : 'rgb(169 172 167)',
                            isEnable: !!raisonBlocage,
                            raisonBlocage,
                            modifiable: !raisonBlocage,
                            motifTronque: `${e?.motif_absence || ''}`.length > AbsenceComponent.MOTIF_DEUX_LIGNES,
                            joursEtat: nbreJourRestant === null ? 'inconnu'
                                : (nbreJourRestant <= 0 ? 'termine'
                                    : (nbreJourRestant <= AbsenceComponent.JOURS_URGENCE ? 'urgent' : 'normal'))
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

    exportToExcel(): void {
        const source = this.filteredData?.length ? this.filteredData : this.dataBenef;
        if (!source?.length) return;

        const rows = source.map((row: any) => ({
            'Agent en absence': row.lib_agent_absence || '',
            'Agent remplaçant': row.lib_agent_remplacant || '',
            'Type d\'absence': row.type_absence || '',
            'Motif': row.motif_absence || '',
            'Période': row.periode || '',
            'Jours restants': row.nbreJourRestant || '',
            'Statut': row.statut_absence_lib || '',
        }));

        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Absences');

        const colWidths = Object.keys(rows[0] || {}).map(key => ({
            wch: Math.max(key.length, ...rows.map((r: any) => String(r[key] || '').length)) + 2
        }));
        ws['!cols'] = colWidths;

        const fileName = `absences_${moment().format('YYYYMMDD_HHmmss')}.xlsx`;
        XLSX.writeFile(wb, fileName);
    }

    getInitials(fullName: string): string {
        if (!fullName?.trim()) return '?';
        const parts = fullName.trim().split(/\s+/);
        return parts.length >= 2
            ? (parts[0][0] + parts[1][0]).toUpperCase()
            : parts[0][0].toUpperCase();
    }

    handleAction(value: any) {
    }

    openModal(e?: any) {
        // Garde défensive : le bouton est déjà grisé, mais rien ne doit ouvrir
        // le formulaire sur une demande figée.
        if (e?.raisonBlocage) return;
        this.modalOpen = true;
        this.dataLigne = e || {};
    }

    handleModal(value: boolean) {
        if (value) {
            this.showAutoAbs(this.users?.datasociete?.uid, '', '', '', '', '');
        }
        this.modalOpen = false;
    }
}