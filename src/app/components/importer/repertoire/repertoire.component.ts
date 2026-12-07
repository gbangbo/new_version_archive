import {Component, OnDestroy, OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from '@angular/forms';
import {Select2Module} from 'ng-select2-component';
import {Select2OverlayWidthDirective} from '../../../shared/directives/select2-overlay-width.directive';
import {NzSplitterModule} from 'ng-zorro-antd/splitter';
import {NzTreeSelectModule} from 'ng-zorro-antd/tree-select';
import {Authorization} from '../../../protect/authorization.service';
import {HttpService} from '../../../core/http.service';
import {environment} from '../../../../environments/environment';
import {ToastrService} from 'ngx-toastr';
import * as XLSX from 'xlsx';
import Swal from "sweetalert2";

@Component({
    selector: 'app-repertoire',
    imports: [
        CommonModule, FormsModule, ReactiveFormsModule,
        Select2Module, NzSplitterModule, NzTreeSelectModule, Select2OverlayWidthDirective,
    ],
    templateUrl: './repertoire.component.html',
    styleUrl: './repertoire.component.scss',
})
export class RepertoireComponent implements OnInit, OnDestroy {
    users: any = [];

    validationForm = new FormGroup({
        // Chaîne boîte
        idsite: new FormControl(''),
        idrayon: new FormControl(''),
        idboites: new FormControl('', Validators.required),
        // Chaîne type de document
        idcategories: new FormControl(''),
        idtype_docs: new FormControl('', Validators.required),
        // Autres
        dataservices: new FormControl<string[]>([], Validators.required),
        // Facultatif : le point d'entrée accepte une importation sans propriétaire.
        dataproprietaire: new FormControl<string[]>([]),
        statut_ocr: new FormControl<number>(0),
    });

    // Données cascades boîte
    dataSites: any[] = [];
    dataRayon: any[] = [];
    dataBoites: any[] = [];

    // Données cascades type doc
    dataSeries: any[] = [];
    dataTypeDocument: any[] = [];

    // Services bénéficiaires
    dataOrg: any[] = [];

    // Propriétaires : les comptes de la société, à qui les documents importés
    // appartiendront.
    dataProprietaires: any[] = [];

    // Loaders
    loadingSite = false;
    loadingRayon = false;
    loadingBoite = false;
    loadingSerie = false;
    loadingType = false;
    loadingOrg = false;
    loadingProprietaire = false;

    // Fichier Excel
    selectedFile: File | null = null;
    excelSheets: string[] = [];
    activeSheet = '';
    excelHeaders: any[] = [];
    excelRows: any[][] = [];
    isDragOver = false;
    isReadingFile = false;
    isSaving = false;

    private workbook: XLSX.WorkBook | null = null;

    // Répertoire des PDF à rapprocher des lignes du fichier Excel.
    // Le navigateur ne donne jamais le chemin absolu du dossier choisi : on ne
    // dispose que de son nom (premier segment de webkitRelativePath) et des
    // fichiers qu'il contient.
    repertoireChoisi = false;
    nomRepertoire = '';
    nbFichiersPdf = 0;
    nbLignesAppariees = 0;
    // Index aligné sur excelRows : nom du PDF trouvé, ou '' si aucun. Calculé
    // une fois par changement plutôt que par un getter appelé à chaque cycle de
    // détection, qui relancerait la recherche pour toutes les lignes affichées.
    fichiersParLigne: string[] = [];
    private pdfParCode = new Map<string, File>();

    constructor(
        private autor: Authorization,
        private httService: HttpService,
        private toast: ToastrService,
    ) {
    }

    ngOnInit(): void {
        // La carte occupe toute la hauteur utile (voir le SCSS) : le pied de
        // page global n'aurait plus sa place dessous. Même parti pris que
        // creer-un-document.
        document.body.classList.add('hide-app-footer');
        this.users = this.autor.getInfosUsers();
        this.showSites(this.users?.datasociete?.uid, '');
        this.showSerie('', '', '');
        this.showOrganigramme(this.users?.datasociete?.uid, '');
        this.showProprietaires(this.users?.datasociete?.uid);
    }

    ngOnDestroy(): void {
        // Rétablit le pied de page global en quittant l'écran
        document.body.classList.remove('hide-app-footer');
    }

    // ── État du formulaire ────────────────────────────────────────

    // Ce qu'il reste à renseigner, libellés compris : le pied de page
    // l'annonce avant le clic plutôt que de laisser découvrir les erreurs
    // champ par champ après coup.
    get champsManquants(): string[] {
        const v = this.validationForm.value;
        const manque: string[] = [];
        if (!v.idcategories) manque.push('Série');
        if (!v.idtype_docs) manque.push('Type de document');
        if (!v.dataservices?.length) manque.push('Service bénéficiaire');
        if (!v.idsite) manque.push('Site');
        if (!v.idrayon) manque.push('Rayon');
        if (!v.idboites) manque.push("Boîte d'archivage");
        if (!this.selectedFile) manque.push('Fichier Excel');
        return manque;
    }

    // ── Chaîne : Site → Rayon → Boîte ────────────────────────────

    showSites(idsociete: string, idsite: string) {
        this.loadingSite = true;
        this.dataSites = [];
        this.httService.getData(
            `${environment.api_url}api/:savesites?idsociete=${idsociete}&idsite=${idsite}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingSite = false;
                if (res.body.status) {
                    this.dataSites = res.body.data.map((e: any) => ({label: e.libelle_sites, value: e.uid}));
                }
            })
            .catch(() => {
                this.loadingSite = false;
            });
    }

    changeSite(event: any) {
        this.dataRayon = [];
        this.dataBoites = [];
        this.validationForm.get('idrayon')?.setValue('');
        this.validationForm.get('idboites')?.setValue('');
        if (!event.value) return;
        this.showRayons(this.users?.datasociete?.uid, '', event.value);
    }

    showRayons(idsociete: string, idrayon: string, idsite: string) {
        this.loadingRayon = true;
        this.dataRayon = [];
        this.httService.getData(
            `${environment.api_url}api/:saverayons?idsociete=${idsociete}&idrayon=${idrayon}&idsite=${idsite}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingRayon = false;
                if (res.body.status) {
                    this.dataRayon = res.body.data.map((e: any) => ({label: e.libelle_rayon, value: e.uid}));
                }
            })
            .catch(() => {
                this.loadingRayon = false;
            });
    }

    changeRayon(event: any) {
        this.dataBoites = [];
        this.validationForm.get('idboites')?.setValue('');
        if (!event.value) return;
        this.showBoites(this.users?.datasociete?.uid, event.value, '');
    }

    showBoites(idsociete: string, idrayon: string, idsite: string) {
        this.loadingBoite = true;
        this.dataBoites = [];
        this.httService.getData(
            `${environment.api_url}api/:saveboites?idsociete=${idsociete}&idrayon=${idrayon}&idsite=${idsite}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingBoite = false;
                if (res.body.status) {
                    this.dataBoites = res.body.data.map((e: any) => ({label: e.code_boites, value: e.uid}));
                }
            })
            .catch(() => {
                this.loadingBoite = false;
            });
    }

    // ── Chaîne : Série → Type de document ────────────────────────

    showSerie(idsociete: string, idtype_document: string, idcategories: string) {
        this.loadingSerie = true;
        this.dataSeries = [];
        this.httService.getData(
            `${environment.api_url}api/:save-categorie-plan-classement?idsociete=${idsociete}&idtype_document=${idtype_document}&idcategories=${idcategories}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingSerie = false;
                if (res.body.status || res.body.success) {
                    this.dataSeries = res.body.data.map((e: any) => ({
                        label: `${e.code_categories || ''}${e.code_categories ? ' - ' : ''}${e.name_categories}`,
                        value: e.uid,
                    }));
                }
            })
            .catch(() => {
                this.loadingSerie = false;
            });
    }

    selectSerie(event: any) {
        this.dataTypeDocument = [];
        this.validationForm.get('idtype_docs')?.setValue('');
        if (!event.value) return;
        this.showTypeDoc('', '', event.value);
    }

    showTypeDoc(idsociete: string, idtype_document: string, idcategories: string) {
        this.loadingType = true;
        this.dataTypeDocument = [];
        this.httService.getData(
            `${environment.api_url}api/:categories-type-documents?idsociete=${idsociete}&idtype_document=${idtype_document}&idcategories=${idcategories}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingType = false;
                if (res.body.status) {
                    this.dataTypeDocument = res.body.data[0].children.map((d: any) => ({
                        ...d.datastype_document,
                        label: d.datastype_document.libelle_type_docs,
                        value: d.datastype_document.uid,
                    }));
                }
            })
            .catch(() => {
                this.loadingType = false;
            });
    }

    // ── Organigramme ──────────────────────────────────────────────

    showOrganigramme(idsociete: string, niveau: string) {
        this.loadingOrg = true;
        this.dataOrg = [];
        this.httService.getData(
            `${environment.api_url}auth/:save-service-organigramme?societe=${idsociete}&niveau=${niveau}`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingOrg = false;
                if (res.body.status || res.body.success) {
                    this.dataOrg = res.body.data.map((e: any, i: number) => this.formatNode(e, i === 0));
                }
            })
            .catch(() => {
                this.loadingOrg = false;
            });
    }

    // ── Propriétaires ────────────────────────────────

    /** Les comptes de la société, propriétaires possibles des documents. */
    showProprietaires(idsociete: string) {
        this.loadingProprietaire = true;
        this.dataProprietaires = [];
        this.httService.getData(
            `${environment.api_url}auth/:liste-des-comptes?idsociete=${idsociete}&idpersonnel=`,
            false, this.users?.access_token || ''
        ).toPromise()
            .then((res: any) => {
                this.loadingProprietaire = false;
                if (!(res?.body?.status || res?.body?.success)) return;

                this.dataProprietaires = (res.body.data || []).map((e: any) => ({
                    ...e,
                    label: `${e?.datapersonnel?.nom ?? ''} ${e?.datapersonnel?.prenom ?? ''}`.trim()
                        || e?.datapersonnel?.emailAgent || '—',
                    value: e?.uid || e?.id,
                }));
            })
            .catch(() => {
                this.loadingProprietaire = false;
            });
    }

    formatNode(node: any, isFirstNode = false): any {
        return {
            title: node.libelle,
            key: node.uid,
            expanded: isFirstNode,
            isLeaf: !node.children || node.children.length === 0,
            children: node.children?.map((c: any) => this.formatNode(c)) || [],
        };
    }

    // ── OCR toggle ────────────────────────────────────────────────

    toggleOcr(event: Event) {
        const checked = (event.target as HTMLInputElement).checked;
        this.validationForm.get('statut_ocr')?.setValue(checked ? 1 : 0);
    }

    // ── Dropzone ──────────────────────────────────────────────────

    onDragOver(event: DragEvent) {
        event.preventDefault();
        this.isDragOver = true;
    }

    onDragLeave() {
        this.isDragOver = false;
    }

    onDrop(event: DragEvent) {
        event.preventDefault();
        this.isDragOver = false;
        const file = event.dataTransfer?.files[0];
        if (file) this.processFile(file);
    }

    onFileInput(event: Event) {
        const file = (event.target as HTMLInputElement).files?.[0];
        if (file) this.processFile(file);
        (event.target as HTMLInputElement).value = '';
    }

    processFile(file: File) {
        if (!/\.(xls|xlsx)$/i.test(file.name)) {
            this.toast.error('Seuls les fichiers Excel (.xls, .xlsx) sont acceptés.', '', {
                positionClass: 'toast-top-right', closeButton: true, timeOut: 3000,
            });
            return;
        }
        this.selectedFile = file;
        this.readExcel(file);
    }

    readExcel(file: File) {
        this.isReadingFile = true;
        const reader = new FileReader();
        reader.onload = (e: any) => {
            const data = new Uint8Array(e.target.result);
            this.workbook = XLSX.read(data, {type: 'array', cellDates: true});
            this.excelSheets = this.workbook.SheetNames;
            this.activeSheet = this.workbook.SheetNames[0];
            this.loadSheet(this.activeSheet);
            this.isReadingFile = false;
        };
        reader.readAsArrayBuffer(file);
    }

    loadSheet(sheetName: string) {
        if (!this.workbook) return;
        const sheet = this.workbook.Sheets[sheetName];
        const rows: any[][] = XLSX.utils.sheet_to_json(sheet, {header: 1}) as any[][];
        this.excelHeaders = rows.length > 0 ? (rows[0] as any[]) : [];
        this.excelRows = rows.length > 1
            ? rows.slice(1)
                .map(row => row.map((cell: any) => this.formatDateValue(cell)))
                .filter(row => row.some(cell => cell !== '' && cell !== null && cell !== undefined))
            : [];
        this.pageCourante = 1;
        this.rapprocherPdf();
    }

    selectSheet(sheet: string) {
        this.activeSheet = sheet;
        this.loadSheet(sheet);
    }

    removeFile() {
        this.selectedFile = null;
        this.workbook = null;
        this.excelSheets = [];
        this.activeSheet = '';
        this.excelHeaders = [];
        this.excelRows = [];
        this.pageCourante = 1;
        // Le répertoire reste choisi : on réimporte souvent un autre fichier
        // Excel pour le même lot de PDF.
        this.fichiersParLigne = [];
        this.nbLignesAppariees = 0;
    }

    // ── Répertoire des PDF ────────────────────────────
    // Une ligne du fichier Excel correspond à un PDF du répertoire lorsque le
    // nom du fichier, extension retirée, vaut sa colonne `code_docs`
    // (CC001251 → CC001251.pdf). La comparaison ignore la casse et les espaces
    // de bord : un code saisi à la main ou un fichier renommé en minuscules ne
    // doivent pas faire échouer le rapprochement.

    // Position de la colonne code_docs dans la feuille, quel que soit
    // l'intitulé exact de l'en-tête (« Code_docs », « code docs »…).
    get colonneCodeDocs(): number {
        return this.excelHeaders.findIndex(h => this.normaliserEntete(h) === 'code_docs');
    }

    onRepertoireInput(event: Event): void {
        const input = event.target as HTMLInputElement;
        const tous = Array.from(input.files || []);
        input.value = '';
        if (!tous.length) return;

        const pdfs = tous.filter(f => /\.pdf$/i.test(f.name));

        this.pdfParCode.clear();
        // Un même code présent deux fois (sous-dossiers) : le premier gagne, et
        // l'écran le signale plutôt que de choisir en silence.
        let doublons = 0;
        for (const f of pdfs) {
            const cle = this.normaliserCode(f.name.replace(/\.pdf$/i, ''));
            if (!cle) continue;
            if (this.pdfParCode.has(cle)) {
                doublons++;
                continue;
            }
            this.pdfParCode.set(cle, f);
        }

        // webkitRelativePath vaut « <dossier>/…/<fichier>.pdf » : seul le nom du
        // dossier racine est connu du navigateur, jamais son chemin complet.
        const chemin = (tous[0] as any)?.webkitRelativePath || '';
        this.nomRepertoire = chemin.split('/')[0] || 'Répertoire sélectionné';
        this.nbFichiersPdf = this.pdfParCode.size;
        this.repertoireChoisi = true;
        this.rapprocherPdf();

        if (!pdfs.length) {
            this.toast.warning('Aucun fichier PDF dans ce répertoire.', '', {
                positionClass: 'toast-top-right', closeButton: true, timeOut: 4000,
            });
        } else if (doublons) {
            this.toast.info(`${doublons} fichier(s) PDF portent un nom déjà présent : le premier a été retenu.`, '', {
                positionClass: 'toast-top-right', closeButton: true, timeOut: 5000,
            });
        }
    }

    retirerRepertoire(): void {
        this.pdfParCode.clear();
        this.repertoireChoisi = false;
        this.nomRepertoire = '';
        this.nbFichiersPdf = 0;
        this.rapprocherPdf();
    }

    // Recalcule la colonne « Fichier PDF » pour toutes les lignes de la feuille.
    private rapprocherPdf(): void {
        if (!this.repertoireChoisi || !this.excelRows.length) {
            this.fichiersParLigne = [];
            this.nbLignesAppariees = 0;
            return;
        }

        const colonne = this.colonneCodeDocs;
        if (colonne < 0) {
            this.fichiersParLigne = this.excelRows.map(() => '');
            this.nbLignesAppariees = 0;
            return;
        }

        let trouves = 0;
        this.fichiersParLigne = this.excelRows.map(row => {
            const cle = this.normaliserCode(row[colonne]);
            const fichier = cle ? this.pdfParCode.get(cle) : undefined;
            if (fichier) trouves++;
            return fichier?.name || '';
        });
        this.nbLignesAppariees = trouves;
    }

    get nbLignesSansFichier(): number {
        return Math.max(0, this.excelRows.length - this.nbLignesAppariees);
    }

    private normaliserCode(valeur: any): string {
        return (valeur ?? '').toString().trim().toLowerCase();
    }

    // ── Pagination de l'aperçu ────────────────────────────────────
    // L'aperçu seul est paginé : l'import porte toujours sur la totalité des
    // lignes de la feuille, quelle que soit la page affichée.

    readonly taillePage = 50;
    pageCourante = 1;

    get nbPages(): number {
        return Math.max(1, Math.ceil(this.excelRows.length / this.taillePage));
    }

    get premiereLigne(): number {
        return (this.pageCourante - 1) * this.taillePage;
    }

    get lignesPage(): any[][] {
        return this.excelRows.slice(this.premiereLigne, this.premiereLigne + this.taillePage);
    }

    allerPage(page: number): void {
        this.pageCourante = Math.min(Math.max(1, page), this.nbPages);
    }

    // Fenêtre glissante : au-delà de sept pages, les numéros lointains sont
    // remplacés par des points de suspension plutôt que de déborder l'en-tête.
    get pagesAffichees(): (number | '…')[] {
        const total = this.nbPages;
        if (total <= 7) return Array.from({length: total}, (_, i) => i + 1);

        const courante = this.pageCourante;
        const pages = new Set<number>([1, total, courante]);
        if (courante > 1) pages.add(courante - 1);
        if (courante < total) pages.add(courante + 1);
        if (courante <= 3) {
            pages.add(2);
            pages.add(3);
            pages.add(4);
        }
        if (courante >= total - 2) {
            pages.add(total - 1);
            pages.add(total - 2);
            pages.add(total - 3);
        }

        const triees = [...pages].filter(p => p >= 1 && p <= total).sort((a, b) => a - b);
        const sortie: (number | '…')[] = [];
        triees.forEach((p, i) => {
            if (i && p - triees[i - 1] > 1) sortie.push('…');
            sortie.push(p);
        });
        return sortie;
    }

    // ── Submit / Reset ────────────────────────────────────────────

    submitForm() {
        this.validationForm.markAllAsTouched();
        if (!this.validationForm.valid) return;
        if (!this.selectedFile) {
            this.toast.warning('Veuillez importer un fichier Excel.', '', {
                positionClass: 'toast-top-right', closeButton: true, timeOut: 3000,
            });
            return;
        }

        const excelJson = this.excelRows.map(row =>
            Object.fromEntries(this.excelHeaders.map((h, i) => [h, row[i] ?? '']))
        );

        // L'index de la ligne est conservé : c'est lui qui relie une ligne du
        // fichier au PDF trouvé dans le répertoire (fichiersParLigne).
        const proprietes_statics = excelJson.map((row, index) => {
            const statics: any = {code_docs: '', date_docs: '', lib_docs: ''};
            const proprietes_dynamics: { proprietes_docs: string; value_proprietes_docs: any }[] = [];

            for (const [key, value] of Object.entries(row)) {
                const formatted = this.formatDateValue(value);
                const cle = this.normaliserEntete(key);

                if (RepertoireComponent.CHAMPS_STATIQUES.includes(cle)) {
                    // Écrit sous le nom canonique attendu par l'API, quel que
                    // soit celui de la colonne du fichier.
                    // La date part en AAAA-MM-JJ, même saisie en texte dans le
                    // classeur ou restée sous forme de série Excel.
                    statics[cle] = cle === 'date_docs' ? this.versDateIso(formatted) : formatted;
                } else {
                    // Une propriété dynamique garde en revanche son intitulé
                    // d'origine : c'est lui que le serveur rapproche des
                    // propriétés déclarées sur le type de document.
                    proprietes_dynamics.push({proprietes_docs: key, value_proprietes_docs: formatted});
                }
            }

            // Fichier PDF rapproché par code_docs, celui-là même qu'affiche la
            // dernière colonne de l'aperçu. Chaîne vide quand la ligne n'a aucune
            // correspondance dans le répertoire : la ligne part quand même, c'est
            // au serveur de décider ce qu'il en fait.
            const nom_fichier = this.fichiersParLigne[index] || '';

            return {...statics, nom_fichier, proprietes_dynamics};
        });

        // Les fichiers ne partent plus en JSON chiffré : la trame suit la voie
        // habituelle, un POST JSON chiffré par `postData`. `fichiers` n'y porte
        // donc que des **noms** — ceux des PDF du répertoire, que le serveur
        // retrouve dans son propre dossier. C'est le sens de cet écran : les
        // pièces sont déjà là, on déclare lesquelles vont avec quelle ligne.
        // Un même fichier servant plusieurs lignes n'est cité qu'une fois.
        const fichiers = [...new Set(this.fichiersParLigne.filter(Boolean))];

        const payload = {
            idsociete: this.users?.datasociete?.uid ?? '',
            iduser: this.users?.uid ?? '',
            idboites: this.validationForm.value.idboites ?? '',
            idtype_docs: this.validationForm.value.idtype_docs ?? '',
            statut_ocr: Number(this.validationForm.value.statut_ocr ?? 0),
            proprietes_statics,
            dataservices: this.setTranformer(this.validationForm.value.dataservices),
            dataproprietaire: (this.validationForm.value.dataproprietaire || [])
                .map((uid: string) => ({idproprietaire: uid})),
            fichiers,
        };
        console.log("payload= ==", payload)
        this.isSaving = true;
        this.httService.postData(
            `${environment.api_url}api/:importation-excel-pdf-pieces`,
            payload,
            this.users?.access_token || ''
        )
            .toPromise()
            .then((res: any) => {
                this.isSaving = false;
                if (res.body.status || res.body.success) {
                    // Import accepté : on repart d'un écran vierge. Sans ça,
                    // le formulaire et le fichier restaient en place et on
                    // pouvait réimporter les mêmes lignes sans s'en rendre compte.
                    this.resetForm();
                    Swal.fire({
                        title: res?.body?.message,
                        icon: 'success',
                        confirmButtonText: 'OK'
                    });
                } else {
                    Swal.fire({
                        title: res?.body?.message,
                        icon: 'error',
                        confirmButtonText: 'OK'
                    });
                }
            })
            .catch((err: any) => {
                this.isSaving = false;
                Swal.fire({
                    title: err?.error?.err?.message || 'Une erreur est survenue !',
                    icon: 'error',
                    confirmButtonText: 'OK'
                });
            });
    }

    // Les trois colonnes reprises telles quelles par l'API. Le reste du
    // fichier part en propriétés dynamiques.
    private static readonly CHAMPS_STATIQUES = ['code_docs', 'date_docs', 'lib_docs'];

    // Un en-tête saisi à la main s'écrit « Code_docs », « code docs »,
    // « date-docs » ou traîne une espace de fin. La comparaison stricte
    // d'avant les renvoyait tous dans les propriétés dynamiques et laissait
    // les trois champs statiques vides sans rien signaler. On compare donc sur
    // un nom normalisé : sans accent, sans casse, espaces, tirets et points
    // ramenés à un tiret bas.
    private normaliserEntete(nom: any): string {
        return (nom ?? '')
            .toString()
            .normalize('NFD')
            .replace(/[̀-ͯ]/g, '')
            .trim()
            .toLowerCase()
            .replace(/[\s\-.]+/g, '_')
            .replace(/_+/g, '_');
    }

    /**
     * La date au format attendu par l'API : AAAA-MM-JJ.
     *
     * Trois provenances possibles dans un classeur : une vraie date (déjà
     * convertie à la lecture), un texte « 01/12/2026 » saisi à la main, ou le
     * numéro de série d'une cellule dont le format de date a été perdu. Ce qui
     * n'est aucune des trois repart inchangé : au serveur de trancher.
     */
    private versDateIso(valeur: any): any {
        if (valeur === null || valeur === undefined || valeur === '') return valeur;

        if (valeur instanceof Date && !isNaN(valeur.getTime())) {
            return this.formatDateValue(valeur);
        }

        const texte = String(valeur).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(texte)) return texte;

        // 01/12/2026, 01-12-2026, 1.12.2026 — jour, mois, année.
        const fr = texte.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
        if (fr) {
            return `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}`;
        }

        // Série Excel : nombre de jours depuis le 30/12/1899.
        if (/^\d+(\.\d+)?$/.test(texte)) {
            const serie = Number(texte);
            if (serie > 0 && serie < 80000) {
                const date = new Date(Date.UTC(1899, 11, 30) + serie * 86400000);
                if (!isNaN(date.getTime())) {
                    return `${date.getUTCFullYear()}`
                        + `-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
                        + `-${String(date.getUTCDate()).padStart(2, '0')}`;
                }
            }
        }

        return valeur;
    }

    private formatDateValue(value: any): any {
        if (value instanceof Date && !isNaN(value.getTime())) {
            const y = value.getFullYear();
            const m = String(value.getMonth() + 1).padStart(2, '0');
            const d = String(value.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }
        return value;
    }

    setTranformer(e: any) {
        if (!e || !e.length) return [];
        return e.map((e: string) => ({
            "idservices": e
        }))
    }

    // Remet l'écran à son état d'ouverture : les champs, les listes filles des
    // cascades, le fichier et son aperçu, et l'état de validation (reset()
    // repasse les contrôles en « untouched », donc plus de messages rouges).
    resetForm() {
        this.validationForm.reset({
            idsite: '',
            idrayon: '',
            idboites: '',
            idcategories: '',
            idtype_docs: '',
            dataservices: [],
            dataproprietaire: [],
            statut_ocr: 0,
        });
        // Les listes filles sont rechargées par les cascades : on les vide pour
        // ne pas laisser les valeurs de l'import précédent.
        this.dataRayon = [];
        this.dataBoites = [];
        this.dataTypeDocument = [];
        this.removeFile();
    }
}
