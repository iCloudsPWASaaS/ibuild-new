$(document).ready(function () {

    // Destroy old datatable
    if ($.fn.DataTable.isDataTable("#zero_config")) {
        $("#zero_config").DataTable().clear().destroy();
    }

    // Init Datatable
    const table = $("#zero_config").DataTable({
        responsive: true,
        autoWidth: false,
        ajax: { url: "/subscriptionplanjson", dataSrc: "data" },
        columns: [
            { data: "name" },
            {
                data: "category",
                render: d => d || "General"
            },

            {
                data: "monthlyPrice",
                render: (d, type, row) => `${row.currencySymbol}${d}`
            },
            {
                data: "yearlyPrice",
                render: (d, type, row) => `${row.currencySymbol}${d} `
            },

            {
                data: null,
                render: row => {
                    const aiMonthly = row.isFree ? "Free built-in models" : `${Number(row.aiMonthlyCredits || 0).toLocaleString()} credits/mo`;
                    const aiYearly = row.isFree ? "" : ` · ${Number(row.aiYearlyCredits || 0).toLocaleString()} credits/yr`;
                    return `
          Service Agents: ${row.monthlyWebsiteLimit == 0 ? "Unlimited" : row.monthlyWebsiteLimit}/mo<br>
          AI credits: ${aiMonthly}${aiYearly}<br>
          AI allowance: ${row.isFree ? "-" : `${row.aiAllowancePercentMonthly ?? 70}% / ${row.aiAllowancePercentYearly ?? 70}%`}<br>
          Workspace Storage: ${Number(row.storageLimit || 0) === 0 ? "Unlimited" : `${Number(row.storageLimit)} MB`}
        `;
                },
            },

            {
                data: "status",
                render: s =>
                    s ?
                        `<span class="badge bg-success">Enabled</span>` :
                        `<span class="badge bg-danger">Disabled</span>`,
            },

            {
                data: null,
                className: "text-center",
                render: (row) => `
          
          <div class="dropdown dropstart">
            <button class="btn btn-sm btn-light rounded-circle" type="button" data-bs-toggle="dropdown">
              <i class="fa-solid fa-ellipsis-vertical"></i>
            </button>

            <ul class="dropdown-menu dropdown-menu-end shadow">

              <li>
                <a class="dropdown-item" href="/addsubscriptionplan/${row._id}">
                  <i class="fa-solid fa-pen-to-square me-2 text-primary"></i>Edit
                </a>
              </li>

              <li>
<button class="dropdown-item toggle-btn"
        data-id="${row._id}">
  <i class="fa-regular ${row.status ? "fa-eye-slash" : "fa-eye"} me-2 text-warning"></i>
  <span>${row.status ? "Disable" : "Enable"}</span>
</button>

              </li>

              <li>
                <button class="dropdown-item delete-btn" data-id="${row._id}">
                  <i class="fa-solid fa-trash me-2 text-danger"></i>
                  Delete
                </button>
              </li>

            </ul>
          </div>

        `,
            },
        ],
        order: [],
    });

    // ---------------------------
    // ENABLE / DISABLE Button
    // ---------------------------
    $("#zero_config").on("click", ".toggle-btn", function () {
        const id = $(this).data("id");

        $.ajax({
            url: `/subscriptionplans/toggle/${id}`,
            type: "PATCH",
            success: (res) => {
                if (res.success) {
                    toastr.success(res.message);
                    table.ajax.reload(null, false);
                } else {
                    toastr.error(res.message);
                }
            },
            error: () => toastr.error("Server error!")
        });
    });

    // ---------------------------
    // DELETE Button
    // ---------------------------
    $("#zero_config").on("click", ".delete-btn", function () {
        const id = $(this).data("id");
        const row = $(this).closest('tr');
       
          Swal.fire({
    title: "Are you sure?",
    text: "This Subscription Plan will be deleted permanently!",
    icon: "warning",
    showCancelButton: true,
    confirmButtonText: "Yes, Delete",
    cancelButtonText: "Cancel"
  }).then((result) => {

    if (!result.isConfirmed) return;

        $.ajax({
            url: `/subscriptionplans/delete/${id}`,
            type: "DELETE",
            success: res => {
                if (res.success) {
                    toastr.success(res.message);
                    // Remove row from table DOM
                    table.row(row).remove().draw(false);
                } else {
                    toastr.error(res.message);
                }
            },
            error: () => toastr.error("Server error!")
        });
    });
      });

});
