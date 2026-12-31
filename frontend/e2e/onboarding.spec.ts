import { expect, test } from "./fixtures";
import { Plan } from "./pages/plan";
import { Settings } from "./pages/settings";
import { Wizard } from "./pages/wizard";

test.use({ mode: "empty" });

test("finish a first plan and persist a reserve change through Settings", async ({
  page,
  browser,
  serverOrigin,
}) => {
  const wizard = new Wizard(page);
  const plan = new Plan(page);

  await wizard.startFromWelcome();
  await expect(page.getByLabel("Household name")).toHaveValue("My household");
  await expect(wizard.firstMonth).toHaveValue("");
  await wizard.enterHousehold({ name: "Maple House", month: "2027-03" });
  await plan.enterAccounts({ cash: "3000", savings: "1200", date: "2027-03-10" });
  await plan.enterTwiceMonthlyPay("2500");
  await wizard.saveAndResume({ reload: true });
  await plan.enterBills({ rent: "1500", internet: "80" });
  await plan.linkInternetAndAddCardService("20");
  await plan.enterSavings({ contribution: "180", reserve: "500" });

  await plan.expectReview({ forecast: "$3,220.00", savings: "$180.00" });
  await plan.reviseContribution("200");
  await plan.expectReview({ forecast: "$3,200.00", savings: "$200.00" });
  await plan.acknowledgeAndFinish();
  await plan.expectDashboard("$100.00");
  await plan.expectOpeningSavings("1200.00");

  const settings = new Settings(page);
  await settings.openSavings();
  await expect(settings.reserve).toHaveValue("500.00");
  await settings.saveReserve("625.25");
  await expect(settings.monthlyReserve).toHaveValue("625.25");

  await Plan.reopenDashboard(browser, serverOrigin, async (freshPage) => {
    await new Plan(freshPage).expectDashboard("$100.00");
    const reopened = new Settings(freshPage);
    await reopened.openSavings();
    await expect(reopened.reserve).toHaveValue("625.25");
  });
});
